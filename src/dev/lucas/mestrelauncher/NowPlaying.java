package dev.lucas.mestrelauncher;

import android.Manifest;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Log;
import android.view.KeyEvent;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLConnection;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** What is playing in the other apps, radio left out. Runs on the main thread, except for the covers. */
class NowPlaying {
    static final int PERMISSION_REQUEST = 1;
    private static final long FORWARD_MS = 10_000;
    private static final int COVER_SIZE = 480;
    private static final String ASKED = "asked-storage";
    // Same as METADATA_KEY_MEDIA_URI, which only has a constant since Android 6.
    private static final String MEDIA_URI = "android.media.metadata.MEDIA_URI";
    private static final String[] COVER_BITMAPS = {MediaMetadata.METADATA_KEY_ALBUM_ART,
            MediaMetadata.METADATA_KEY_ART, MediaMetadata.METADATA_KEY_DISPLAY_ICON};
    private static final String[] COVER_ADDRESSES = {MediaMetadata.METADATA_KEY_ALBUM_ART_URI,
            MediaMetadata.METADATA_KEY_ART_URI, MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI};

    private final MainActivity activity;
    private final AudioManager audio;
    private final MediaSessionManager sessions;
    private final ComponentName access;
    private final MediaSessionManager.OnActiveSessionsChangedListener sessionChanges = this::pick;
    private final ExecutorService coverMaker = Executors.newSingleThreadExecutor();
    private boolean allowed;
    private volatile MediaController controller;
    private volatile int coverOrder;
    // Touched by coverMaker only.
    private String coverSent;
    private String announcedTitle = "";
    private String announcedArtist = "";

    private final MediaController.Callback playerChanges = new MediaController.Callback() {
        @Override
        public void onMetadataChanged(MediaMetadata metadata) {
            report();
            sendCover(false);
        }

        @Override
        public void onPlaybackStateChanged(PlaybackState state) {
            refresh();
        }

        @Override
        public void onSessionDestroyed() {
            refresh();
        }
    };

    // Older players also announce the song to everyone, which works without notification access.
    private final BroadcastReceiver announcements = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            boolean playing = intent.getBooleanExtra("playing", true);
            String title = intent.getStringExtra("track");
            String artist = intent.getStringExtra("artist");
            announcedTitle = playing && title != null ? title : "";
            announcedArtist = playing && artist != null ? artist : "";
            report();
        }
    };

    NowPlaying(MainActivity activity) {
        this.activity = activity;
        this.audio = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
        this.sessions = (MediaSessionManager) activity.getSystemService(Context.MEDIA_SESSION_SERVICE);
        this.access = new ComponentName(activity, MediaAccess.class);
        IntentFilter filter = new IntentFilter("com.android.music.metachanged");
        filter.addAction("com.android.music.playstatechanged");
        filter.addAction("com.spotify.music.metadatachanged");
        activity.registerReceiver(announcements, filter);
    }

    void close() {
        activity.unregisterReceiver(announcements);
        if (allowed) {
            sessions.removeOnActiveSessionsChangedListener(sessionChanges);
        }
        follow(null);
        coverMaker.shutdownNow();
    }

    /** For a page that has just been loaded and knows nothing. */
    void resend() {
        refresh();
        sendCover(true);
    }

    /** Also notices when the notification access was given or taken away. */
    void refresh() {
        try {
            List<MediaController> active = sessions.getActiveSessions(access);
            if (!allowed) {
                sessions.addOnActiveSessionsChangedListener(sessionChanges, access);
                allowed = true;
            }
            pick(active);
        } catch (RuntimeException e) {
            allowed = false;
            follow(null);
            report();
        }
    }

    void next() {
        if (controller != null) {
            controller.getTransportControls().skipToNext();
        } else {
            pressKey(KeyEvent.KEYCODE_MEDIA_NEXT);
        }
    }

    void toggle() {
        if (controller == null) {
            pressKey(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
        } else if (isPlaying(controller)) {
            controller.getTransportControls().pause();
        } else {
            controller.getTransportControls().play();
        }
    }

    /** False when nothing is playing or the player has no screen. */
    boolean openPlayer() {
        MediaController player = controller;
        if (player == null) {
            return false;
        }
        try {
            PendingIntent screen = player.getSessionActivity();
            if (screen != null) {
                screen.send();
                return true;
            }
            Intent launch = activity.getPackageManager().getLaunchIntentForPackage(player.getPackageName());
            if (launch != null) {
                activity.startActivity(launch);
                return true;
            }
        } catch (PendingIntent.CanceledException | RuntimeException e) {
            Log.w(MainActivity.TAG, "player did not open", e);
        }
        return false;
    }

    void forward() {
        PlaybackState state = controller == null ? null : controller.getPlaybackState();
        if (state == null) {
            pressKey(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD);
        } else if ((state.getActions() & PlaybackState.ACTION_SEEK_TO) != 0) {
            long target = position(state) + FORWARD_MS;
            MediaMetadata metadata = controller.getMetadata();
            long duration = metadata == null ? 0 : metadata.getLong(MediaMetadata.METADATA_KEY_DURATION);
            controller.getTransportControls().seekTo(duration > 0 ? Math.min(target, duration) : target);
        } else {
            controller.getTransportControls().fastForward();
        }
    }

    private static long position(PlaybackState state) {
        if (state.getState() != PlaybackState.STATE_PLAYING) {
            return state.getPosition();
        }
        long elapsed = SystemClock.elapsedRealtime() - state.getLastPositionUpdateTime();
        return state.getPosition() + (long) (elapsed * state.getPlaybackSpeed());
    }

    private void pressKey(int key) {
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, key));
        audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, key));
    }

    private void pick(List<MediaController> active) {
        MediaController best = null;
        if (active != null) {
            for (MediaController candidate : active) {
                if (Slots.isRadio(candidate.getPackageName())) {
                    continue;
                }
                if (isPlaying(candidate)) {
                    best = candidate;
                    break;
                }
                if (best == null) {
                    best = candidate;
                }
            }
        }
        follow(best);
        report();
    }

    private void follow(MediaController next) {
        if (controller != null && next != null && controller.getSessionToken().equals(next.getSessionToken())) {
            return;
        }
        if (controller != null) {
            controller.unregisterCallback(playerChanges);
        }
        controller = next;
        if (controller != null) {
            controller.registerCallback(playerChanges);
        }
        sendCover(false);
    }

    private static boolean isPlaying(MediaController player) {
        PlaybackState state = player.getPlaybackState();
        return state != null && state.getState() == PlaybackState.STATE_PLAYING;
    }

    private void report() {
        String title = "";
        String artist = "";
        String app = "";
        String clip = "";
        long position = 0;
        if (controller != null) {
            MediaMetadata metadata = controller.getMetadata();
            if (metadata != null) {
                title = text(metadata.getDescription().getTitle());
                artist = text(metadata.getDescription().getSubtitle());
                clip = clip(metadata);
            }
            PlaybackState state = controller.getPlaybackState();
            position = state == null ? 0 : position(state);
            app = appName(controller.getPackageName());
        } else if (!allowed) {
            title = announcedTitle;
            artist = announcedArtist;
        }
        try {
            activity.callPage("onMedia", new JSONObject()
                    .put("allowed", allowed)
                    .put("title", title)
                    .put("artist", artist)
                    .put("app", app)
                    .put("clip", clip)
                    .put("position", position)
                    .put("playing", controller != null ? isPlaying(controller) : !title.isEmpty())
                    .toString());
        } catch (JSONException e) {
            Log.w(MainActivity.TAG, "media report failed", e);
        }
    }

    /**
     * Android never shares the frames of another app's video, only what the player publishes. Some publish
     * the address of the file, and the page then plays it muted next to the cover.
     */
    private String clip(MediaMetadata metadata) {
        String address = metadata.getString(MEDIA_URI);
        if (address == null || !isLocal(Uri.parse(address))) {
            return "";
        }
        try {
            Uri uri = Uri.parse(address);
            String type = "content".equals(uri.getScheme()) ? activity.getContentResolver().getType(uri)
                    : URLConnection.guessContentTypeFromName(uri.getLastPathSegment());
            return type != null && type.startsWith("video/") && canReadStorage() ? address : "";
        } catch (RuntimeException e) {
            return "";
        }
    }

    private boolean canReadStorage() {
        if (Build.VERSION.SDK_INT < 23
                || activity.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) {
            return true;
        }
        SharedPreferences saved = activity.getSharedPreferences("media", Context.MODE_PRIVATE);
        if (!saved.getBoolean(ASKED, false)) {
            saved.edit().putBoolean(ASKED, true).apply();
            activity.requestPermissions(new String[] {Manifest.permission.READ_EXTERNAL_STORAGE}, PERMISSION_REQUEST);
        }
        return false;
    }

    private static boolean isLocal(Uri uri) {
        return "content".equals(uri.getScheme()) || "file".equals(uri.getScheme());
    }

    /** Answers through window.onCover, with an empty text when there is no cover. */
    private void sendCover(boolean again) {
        int order = ++coverOrder;
        MediaController player = controller;
        coverMaker.execute(() -> {
            if (order != coverOrder && !again) {
                return;
            }
            String cover = "";
            try {
                cover = cover(player == null ? null : player.getMetadata());
            } catch (IOException | RuntimeException e) {
                Log.i(MainActivity.TAG, "no cover: " + e);
            }
            if (player == controller && (again || !cover.equals(coverSent))) {
                coverSent = cover;
                activity.callPage("onCover", cover);
            }
        });
    }

    private String cover(MediaMetadata metadata) throws IOException {
        if (metadata == null) {
            return "";
        }
        Bitmap picture = null;
        for (int i = 0; i < COVER_BITMAPS.length && picture == null; i++) {
            picture = metadata.getBitmap(COVER_BITMAPS[i]);
        }
        for (int i = 0; i < COVER_ADDRESSES.length && picture == null; i++) {
            String address = metadata.getString(COVER_ADDRESSES[i]);
            picture = address != null && isLocal(Uri.parse(address)) ? read(Uri.parse(address)) : null;
        }
        if (picture == null) {
            return "";
        }
        float scale = Math.min(1, (float) COVER_SIZE / Math.max(picture.getWidth(), picture.getHeight()));
        Bitmap small = scale == 1 ? picture : Bitmap.createScaledBitmap(picture,
                Math.max(1, Math.round(picture.getWidth() * scale)), Math.max(1, Math.round(picture.getHeight() * scale)), true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        small.compress(Bitmap.CompressFormat.JPEG, 85, out);
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    private Bitmap read(Uri uri) throws IOException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(in, null, options);
        }
        options.inJustDecodeBounds = false;
        options.inSampleSize = Math.max(1, Math.min(options.outWidth, options.outHeight) / COVER_SIZE);
        try (InputStream in = activity.getContentResolver().openInputStream(uri)) {
            return BitmapFactory.decodeStream(in, null, options);
        }
    }

    private String appName(String packageName) {
        PackageManager packages = activity.getPackageManager();
        try {
            return packages.getApplicationLabel(packages.getApplicationInfo(packageName, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    private static String text(CharSequence value) {
        return value == null ? "" : value.toString();
    }
}
