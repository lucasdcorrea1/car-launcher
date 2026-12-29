package dev.lucas.mestrelauncher;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;

import java.util.Arrays;
import java.util.List;

/**
 * How each button finds its app: exact packages first, then keywords matched against package name
 * and label, then standard Android intents. The head unit packages are the usual ones for
 * FYT/Topway/Microntek units and still have to be confirmed on the real device.
 */
final class Slots {
    static final class Rule {
        final String[] packages;
        final String[] keywords;
        final Intent[] fallbacks;

        Rule(String[] packages, String[] keywords, Intent... fallbacks) {
            this.packages = packages;
            this.keywords = keywords;
            this.fallbacks = fallbacks;
        }
    }

    private static final List<String> RADIOS =
            Arrays.asList("com.syu.radio", "com.tw.radio", "com.microntek.radio", "com.nwd.radio");

    private Slots() {
    }

    static Rule rule(String slot) {
        switch (slot) {
            case "phone":
                return new Rule(
                        new String[] {"com.syu.bt", "com.tw.bt", "com.microntek.bluetooth", "com.nwd.bt"},
                        new String[] {"btphone", "bluetooth", "dialer"},
                        new Intent(Intent.ACTION_DIAL),
                        new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
            case "carplay":
                return new Rule(
                        new String[] {"com.zjinnova.zlink", "com.suding.speedplay",
                                "cn.manstep.phonemirrorBox"},
                        new String[] {"zlink", "carplay", "speedplay", "tlink", "autokit", "carlink"});
            case "maps":
                return new Rule(
                        new String[] {"com.waze", "com.google.android.apps.maps"},
                        new String[] {"waze", "maps", "mapas", "navi"},
                        new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0")));
            case "gmaps":
                // Waze has its own button next to this one.
                return new Rule(
                        new String[] {"com.google.android.apps.maps"},
                        new String[] {"maps", "mapas", "navi"},
                        new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0")));
            // No keywords for these three: "youtube" would also match YouTube Music.
            case "waze":
                return new Rule(new String[] {"com.waze"}, new String[0]);
            case "youtube":
                return new Rule(new String[] {"com.google.android.youtube"}, new String[0]);
            case "whatsapp":
                return new Rule(new String[] {"com.whatsapp", "com.whatsapp.w4b"}, new String[0]);
            case "messages":
                return new Rule(
                        new String[] {"com.google.android.apps.messaging", "com.android.mms"},
                        new String[] {"messaging", "mensagens"},
                        new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MESSAGING));
            case "music":
                return new Rule(
                        new String[] {"com.syu.music", "com.tw.music", "com.microntek.music",
                                "com.spotify.music", "com.google.android.apps.youtube.music"},
                        new String[] {"music", "música", "musica"},
                        new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC));
            case "shiftpower":
                // Official app: play.google.com/store/apps/details?id=com.faaftech.shiftpower
                return new Rule(
                        new String[] {"com.faaftech.shiftpower"},
                        new String[] {"shiftpower"});
            case "settings":
                return new Rule(new String[0], new String[0], new Intent(Settings.ACTION_SETTINGS));
            default:
                return null;
        }
    }

    /** Radio apps also publish a media session, but the sound card leaves them out. */
    static boolean isRadio(String packageName) {
        return RADIOS.contains(packageName) || packageName.contains("fmradio");
    }

    /** Download page for head units without the Play Store. Only WhatsApp publishes its own APK. */
    static String apkPage(String slot) {
        switch (slot) {
            case "waze":
                return "https://www.apkmirror.com/apk/waze/waze-gps-maps-traffic-alerts-live-navigation/";
            case "youtube":
                return "https://www.apkmirror.com/apk/google-inc/youtube/";
            case "whatsapp":
                return "https://www.whatsapp.com/android";
            default:
                return null;
        }
    }
}
