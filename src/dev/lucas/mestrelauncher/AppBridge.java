package dev.lucas.mestrelauncher;

import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Methods the web page can call. Every one returns a value instead of throwing. */
class AppBridge {
    private static final int ICON_SIZE = 96;
    private static final int MAX_TRIES = 2;

    private final MainActivity activity;
    private final PackageManager packages;
    private final SharedPreferences choices;
    private final SharedPreferences tries;
    private final ExecutorService iconLoader = Executors.newSingleThreadExecutor();

    AppBridge(MainActivity activity) {
        this.activity = activity;
        this.packages = activity.getPackageManager();
        this.choices = activity.getSharedPreferences("choices", MainActivity.MODE_PRIVATE);
        this.tries = activity.getSharedPreferences("tries", MainActivity.MODE_PRIVATE);
    }

    @JavascriptInterface
    public String open(String slot) {
        try {
            for (Intent intent : candidates(slot)) {
                if (start(intent)) {
                    return result(true, describe(intent));
                }
            }
        } catch (RuntimeException e) {
            Log.w(MainActivity.TAG, "open " + slot + " failed", e);
        }
        Log.i(MainActivity.TAG, "open " + slot + ": no app found");
        return result(false, "");
    }

    @JavascriptInterface
    public String openComponent(String component) {
        ComponentName name = ComponentName.unflattenFromString(component);
        return result(name != null && start(launchIntent(name)), component);
    }

    /** Remembers which app a button opens; an empty component restores the automatic choice. */
    @JavascriptInterface
    public void choose(String slot, String component) {
        if (component.isEmpty()) {
            choices.edit().remove(slot).apply();
        } else {
            choices.edit().putString(slot, component).apply();
        }
    }

    @JavascriptInterface
    public String apps() {
        JSONArray list = new JSONArray();
        try {
            List<ResolveInfo> found = launchable();
            Collator collator = Collator.getInstance(new Locale("pt", "BR"));
            Collections.sort(found, (a, b) -> collator.compare(label(a), label(b)));
            for (ResolveInfo info : found) {
                JSONObject app = new JSONObject();
                app.put("label", label(info));
                app.put("component", component(info).flattenToString());
                list.put(app);
            }
        } catch (RuntimeException | JSONException e) {
            Log.w(MainActivity.TAG, "apps failed", e);
        }
        return list.toString();
    }

    /** Answers later through window.onIcon, so a slow device never blocks the page. */
    @JavascriptInterface
    public void loadIcon(String component) {
        iconLoader.execute(() -> {
            String data = icon(component);
            if (!data.isEmpty()) {
                activity.callPage("onIcon", component, data);
            }
        });
    }

    private String icon(String component) {
        try {
            Drawable drawable = packages.getActivityIcon(ComponentName.unflattenFromString(component));
            Bitmap bitmap = Bitmap.createBitmap(ICON_SIZE, ICON_SIZE, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, ICON_SIZE, ICON_SIZE);
            drawable.draw(canvas);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
            bitmap.recycle();
            return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    /** Store page of the first package of a button; head units without the Play Store get the web page. */
    @JavascriptInterface
    public String openStore(String slot) {
        Slots.Rule rule = Slots.rule(slot);
        if (rule == null || rule.packages.length == 0) {
            return result(false, "");
        }
        String id = "details?id=" + rule.packages[0];
        return result(start(new Intent(Intent.ACTION_VIEW, Uri.parse("market://" + id)))
                || start(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/" + id))), "");
    }

    @JavascriptInterface
    public String openApk(String slot) {
        String page = Slots.apkPage(slot);
        return result(page != null && start(new Intent(Intent.ACTION_VIEW, Uri.parse(page))), "");
    }

    /**
     * Some video drivers take the whole process down, and a home app would then crash forever. Each part
     * asks before starting and reports when it worked; after MAX_TRIES silent ends it is refused.
     */
    @JavascriptInterface
    public boolean canTry(String part) {
        int count = tries.getInt(part, 0);
        if (count >= MAX_TRIES) {
            Log.w(MainActivity.TAG, part + " is off: it never finished starting");
            return false;
        }
        // commit, not apply: it has to be on disk before the crash.
        return tries.edit().putInt(part, count + 1).commit();
    }

    @JavascriptInterface
    public void survived(String part) {
        tries.edit().remove(part).apply();
    }

    /** System screen where the default home app is picked. */
    @JavascriptInterface
    public String openHomeChooser() {
        return result(start(new Intent(Settings.ACTION_HOME_SETTINGS))
                || start(new Intent(Settings.ACTION_SETTINGS)), "");
    }

    /** Answers through window.onVolume, window.onMedia and window.onCover, now and whenever something changes. */
    @JavascriptInterface
    public void refreshSound() {
        activity.runOnUiThread(() -> {
            activity.volume.report();
            activity.nowPlaying.resend();
        });
    }

    @JavascriptInterface
    public void setVolume(int level) {
        activity.volume.set(level);
    }

    @JavascriptInterface
    public void toggleMute() {
        activity.volume.toggleMute();
    }

    @JavascriptInterface
    public void mediaNext() {
        activity.runOnUiThread(() -> activity.nowPlaying.next());
    }

    @JavascriptInterface
    public void mediaForward() {
        activity.runOnUiThread(() -> activity.nowPlaying.forward());
    }

    @JavascriptInterface
    public void mediaToggle() {
        activity.runOnUiThread(() -> activity.nowPlaying.toggle());
    }

    /** Opens the app of the current song. */
    @JavascriptInterface
    public String openPlayer() {
        return result(activity.nowPlaying.openPlayer(), "");
    }

    /** System screen that lets the launcher read the name of the song. */
    @JavascriptInterface
    public String openMediaAccess() {
        return result(start(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")), "");
    }

    /** This one and the two below answer through window.onUpdate. */
    @JavascriptInterface
    public void checkUpdate() {
        activity.updater.check();
    }

    @JavascriptInterface
    public void downloadUpdate() {
        activity.updater.download();
    }

    @JavascriptInterface
    public void installUpdate() {
        activity.updater.install();
    }

    @JavascriptInterface
    public String version() {
        try {
            return packages.getPackageInfo(activity.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    private List<Intent> candidates(String slot) {
        List<Intent> intents = new ArrayList<>();
        String chosen = choices.getString(slot, null);
        if (chosen != null) {
            intents.add(launchIntent(ComponentName.unflattenFromString(chosen)));
        }
        Slots.Rule rule = Slots.rule(slot);
        if (rule == null) {
            return intents;
        }
        List<ResolveInfo> installed = launchable();
        for (String packageName : rule.packages) {
            for (ResolveInfo info : installed) {
                if (info.activityInfo.packageName.equals(packageName)) {
                    intents.add(launchIntent(component(info)));
                }
            }
        }
        for (String keyword : rule.keywords) {
            for (ResolveInfo info : installed) {
                String text = (info.activityInfo.packageName + " " + label(info)).toLowerCase(Locale.ROOT);
                if (text.contains(keyword)) {
                    intents.add(launchIntent(component(info)));
                }
            }
        }
        for (Intent fallback : rule.fallbacks) {
            intents.add(new Intent(fallback));
        }
        return intents;
    }

    private List<ResolveInfo> launchable() {
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> found = new ArrayList<>();
        for (ResolveInfo info : packages.queryIntentActivities(main, 0)) {
            if (!info.activityInfo.packageName.equals(activity.getPackageName())) {
                found.add(info);
            }
        }
        return found;
    }

    private Intent launchIntent(ComponentName name) {
        return new Intent(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .setComponent(name);
    }

    private boolean start(Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
            activity.startActivity(intent);
            Log.i(MainActivity.TAG, "started " + describe(intent));
            return true;
        } catch (RuntimeException e) {
            Log.i(MainActivity.TAG, "cannot start " + describe(intent) + ": " + e.getClass().getSimpleName());
            return false;
        }
    }

    private String describe(Intent intent) {
        ComponentName name = intent.getComponent();
        return name != null ? name.flattenToShortString() : String.valueOf(intent.getAction());
    }

    private String label(ResolveInfo info) {
        CharSequence label = info.loadLabel(packages);
        return label == null ? info.activityInfo.packageName : label.toString();
    }

    private static ComponentName component(ResolveInfo info) {
        return new ComponentName(info.activityInfo.packageName, info.activityInfo.name);
    }

    private static String result(boolean ok, String detail) {
        try {
            return new JSONObject().put("ok", ok).put("detail", detail).toString();
        } catch (JSONException e) {
            return "{\"ok\":false,\"detail\":\"\"}";
        }
    }
}
