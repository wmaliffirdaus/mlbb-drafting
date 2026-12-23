package app.draftcoach;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Display;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;

/** Keeps the newest picture of the shared screen in memory. Nothing is sent anywhere, and nothing is stored unless samples are switched on. */
public class ScreenService extends Service {
    static volatile boolean running;
    static volatile int samplesLeft;
    private static byte[] latest; // guarded by the class
    private static final int LONG_EDGE = 1600, FRAME_GAP = 350, SAMPLE_GAP = 4000;

    private HandlerThread thread;
    private Handler worker;
    private volatile MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private DisplayManager.DisplayListener rotation;
    private long lastFrame, lastSample;

    static synchronized String takeFrame() {
        if (latest == null) return "";
        String s = Base64.encodeToString(latest, Base64.NO_WRAP);
        latest = null;
        return s;
    }
    private static synchronized void put(byte[] jpeg) { latest = jpeg; }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i == null || "stop".equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("screen", "Draft tracking", NotificationManager.IMPORTANCE_LOW));
        PendingIntent stop = PendingIntent.getService(this, 0, new Intent(this, ScreenService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, "screen").setSmallIcon(R.drawable.ic_eye).setContentTitle("Watching the draft").setContentText("The picture stays on this phone.")
            .setContentIntent(open).setOngoing(true).addAction(new Notification.Action.Builder(null, "Stop", stop).build()).build();
        startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);

        release();
        thread = new HandlerThread("screen"); thread.start(); worker = new Handler(thread.getLooper());
        Intent data = Build.VERSION.SDK_INT >= 33 ? i.getParcelableExtra("data", Intent.class) : i.getParcelableExtra("data");
        projection = data == null ? null : getSystemService(MediaProjectionManager.class).getMediaProjection(i.getIntExtra("code", 0), data);
        if (projection == null) { stopSelf(); return START_NOT_STICKY; }
        MediaProjection mine = projection;
        projection.registerCallback(new MediaProjection.Callback() {
            // Starting again also stops the old session, and that must not end the new one.
            @Override public void onStop() { if (projection == mine) stopSelf(); }
            @Override public void onCapturedContentResize(int w, int h) { resize(w, h); }
        }, worker);
        Point p = screenSize();
        int[] s = scaled(p.x, p.y);
        reader = newReader(s[0], s[1]);
        display = projection.createVirtualDisplay("draft", s[0], s[1], getResources().getConfiguration().densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, worker);
        if (Build.VERSION.SDK_INT < 34) { // newer versions report size changes through the callback above
            rotation = new DisplayManager.DisplayListener() {
                @Override public void onDisplayAdded(int d) { }
                @Override public void onDisplayRemoved(int d) { }
                @Override public void onDisplayChanged(int d) { if (d == Display.DEFAULT_DISPLAY) { Point q = screenSize(); resize(q.x, q.y); } }
            };
            getSystemService(DisplayManager.class).registerDisplayListener(rotation, worker);
        }
        running = true;
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation") private Point screenSize() {
        Point p = new Point(); getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealSize(p); return p;
    }
    private static int[] scaled(int w, int h) {
        float k = Math.min(1f, LONG_EDGE / (float) Math.max(w, h));
        return new int[] { Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)) };
    }
    private ImageReader newReader(int w, int h) {
        ImageReader r = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 2);
        r.setOnImageAvailableListener(this::onImage, worker);
        return r;
    }
    /** Runs on the worker thread, like onImage, so the reader is never closed while in use. */
    private void resize(int w, int h) {
        if (display == null || w <= 0 || h <= 0) return;
        int[] s = scaled(w, h);
        if (s[0] == reader.getWidth() && s[1] == reader.getHeight()) return;
        ImageReader old = reader;
        reader = newReader(s[0], s[1]);
        display.resize(s[0], s[1], getResources().getConfiguration().densityDpi);
        display.setSurface(reader.getSurface());
        old.close();
    }

    private void onImage(ImageReader r) {
        if (r != reader) return;
        try (Image img = r.acquireLatestImage()) {
            long now = System.currentTimeMillis();
            if (img == null || now - lastFrame < FRAME_GAP) return;
            lastFrame = now;
            Image.Plane plane = img.getPlanes()[0];
            ByteBuffer buf = plane.getBuffer();
            int w = img.getWidth(), h = img.getHeight();
            Bitmap wide = Bitmap.createBitmap(plane.getRowStride() / plane.getPixelStride(), h, Bitmap.Config.ARGB_8888);
            wide.copyPixelsFromBuffer(buf);
            Bitmap shot = wide.getWidth() == w ? wide : Bitmap.createBitmap(wide, 0, 0, w, h);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            shot.compress(Bitmap.CompressFormat.JPEG, 85, out);
            if (shot != wide) shot.recycle();
            wide.recycle();
            put(out.toByteArray());
            // Drafts are landscape, so skip menus and home screens in portrait.
            if (samplesLeft > 0 && w > h && now - lastSample >= SAMPLE_GAP) { lastSample = now; if (save(out.toByteArray(), now)) samplesLeft--; else samplesLeft = 0; }
        }
    }
    private boolean save(byte[] jpeg, long now) {
        ContentValues v = new ContentValues();
        v.put(MediaStore.Images.Media.DISPLAY_NAME, "draft-" + now + ".jpg");
        v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Draft Coach");
        Uri u = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
        if (u == null) return false;
        try (OutputStream o = getContentResolver().openOutputStream(u)) { if (o == null) return false; o.write(jpeg); return true; } catch (IOException e) { return false; }
    }

    private void release() {
        running = false;
        if (rotation != null) { getSystemService(DisplayManager.class).unregisterDisplayListener(rotation); rotation = null; }
        MediaProjection p = projection; projection = null;
        VirtualDisplay d = display; ImageReader r = reader; display = null;
        if (d != null) d.release();
        if (p != null) p.stop();
        if (thread != null) { worker.post(() -> { if (r != null) r.close(); }); thread.quitSafely(); thread = null; }
        put(null);
    }
    @Override public void onDestroy() { release(); samplesLeft = 0; super.onDestroy(); }
}
