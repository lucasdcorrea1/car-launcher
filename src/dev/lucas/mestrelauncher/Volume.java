package dev.lucas.mestrelauncher;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

/** Media volume. The page hears about every change, also the ones made with the physical knob. */
class Volume {
    private static final String BEFORE_MUTE = "before-mute";

    private final MainActivity activity;
    private final AudioManager audio;
    private final SharedPreferences saved;

    private final BroadcastReceiver changes = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            report();
        }
    };

    Volume(MainActivity activity) {
        this.activity = activity;
        this.audio = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
        this.saved = activity.getSharedPreferences("volume", Context.MODE_PRIVATE);
        IntentFilter filter = new IntentFilter("android.media.VOLUME_CHANGED_ACTION");
        filter.addAction("android.media.STREAM_MUTE_CHANGED_ACTION");
        activity.registerReceiver(changes, filter);
    }

    void close() {
        activity.unregisterReceiver(changes);
    }

    void report() {
        try {
            activity.callPage("onVolume", new JSONObject()
                    .put("level", level())
                    .put("max", audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
                    .put("fixed", audio.isVolumeFixed())
                    .toString());
        } catch (JSONException e) {
            Log.w(MainActivity.TAG, "volume report failed", e);
        }
    }

    void set(int level) {
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        try {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, Math.max(0, Math.min(max, level)), 0);
        } catch (SecurityException e) {
            Log.w(MainActivity.TAG, "volume refused", e);
        }
    }

    /** Volume zero is the mute: the mute calls of Android differ before and after version 6. */
    void toggleMute() {
        int level = level();
        if (level > 0) {
            saved.edit().putInt(BEFORE_MUTE, level).apply();
            set(0);
        } else {
            set(saved.getInt(BEFORE_MUTE, Math.max(1, audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC) / 3)));
        }
        report();
    }

    private int level() {
        return audio.getStreamVolume(AudioManager.STREAM_MUSIC);
    }
}
