package dev.lucas.mestrelauncher;

import android.net.Uri;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

/** A music file of this device. */
final class Song {
    private static final Pattern MARKS = Pattern.compile("\\p{M}");

    final Uri uri;
    final String title;
    final String artist;
    /** 0 when only opening the file tells. */
    final long duration;
    private final String words;

    Song(Uri uri, String title, String artist, long duration) {
        this.uri = uri;
        this.title = title;
        this.artist = artist;
        this.duration = duration;
        this.words = plain(title + " " + artist);
    }

    boolean matches(String plainQuery) {
        return words.contains(plainQuery);
    }

    /** Without accents and capitals, for the search. */
    static String plain(String text) {
        String bare = isAscii(text) ? text : MARKS.matcher(Normalizer.normalize(text, Normalizer.Form.NFD)).replaceAll("");
        return bare.toLowerCase(Locale.ROOT).trim();
    }

    private static boolean isAscii(String text) {
        for (int i = 0; i < text.length(); i++) {
            if (text.charAt(i) > 127) {
                return false;
            }
        }
        return true;
    }
}
