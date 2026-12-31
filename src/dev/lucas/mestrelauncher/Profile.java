package dev.lucas.mestrelauncher;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Who the music is for. Normal: everything, as it is. Vitória: what she likes first, learned from the hearts and from
 * the songs she skips, both counted only while her profile is on. Família: nothing explicit. Used from any thread.
 */
class Profile {
    static final String NORMAL = "normal";
    static final String VITORIA = "vitoria";
    static final String FAMILIA = "familia";
    /** How androidx, and the players that follow it, mark an explicit song. */
    static final String EXPLICIT = "android.media.IS_EXPLICIT";

    /** Leaving a song sooner than this says something about it. */
    private static final long SKIP_MS = 30_000;
    /** So many skips, without a heart, take a song out of her list; the search still finds it. */
    private static final int REJECTED = 3;
    private static final int MOST_OF_ARTIST = 3;
    private static final String CHOSEN = "chosen";
    private static final String LIKE = "+";
    private static final String SKIP = "-";

    private static Profile instance;

    private final Context context;
    private final SharedPreferences saved;
    private final SharedPreferences taste;
    private final Map<String, Integer> likes = new HashMap<>();
    private final Map<String, Integer> skips = new HashMap<>();
    /** The files already opened, and whether they are explicit. */
    private final Map<Uri, Boolean> opened = new ConcurrentHashMap<>();
    private volatile String chosen;

    static synchronized Profile get(Context context) {
        if (instance == null) {
            instance = new Profile(context.getApplicationContext());
        }
        return instance;
    }

    private Profile(Context context) {
        this.context = context;
        this.saved = context.getSharedPreferences("profile", Context.MODE_PRIVATE);
        this.taste = context.getSharedPreferences("taste-vitoria", Context.MODE_PRIVATE);
        this.chosen = saved.getString(CHOSEN, NORMAL);
        for (Map.Entry<String, ?> one : taste.getAll().entrySet()) {
            (one.getKey().startsWith(LIKE) ? likes : skips).put(one.getKey().substring(1), (Integer) one.getValue());
        }
    }

    String chosen() {
        return chosen;
    }

    boolean is(String profile) {
        return chosen.equals(profile);
    }

    void choose(String profile) {
        chosen = profile.equals(VITORIA) || profile.equals(FAMILIA) ? profile : NORMAL;
        saved.edit().putString(CHOSEN, chosen).apply();
    }

    /** The files this profile plays, in its order. Slow the first time for the family, because it opens every file. */
    List<Song> pick(List<Song> songs, boolean searching) {
        String profile = chosen;
        List<Song> picked = profile.equals(FAMILIA) ? clean(songs) : profile.equals(VITORIA) ? liked(songs, searching) : songs;
        Log.i(MainActivity.TAG, "profile " + profile + ": " + picked.size() + " of " + songs.size() + " songs");
        return picked;
    }

    private List<Song> clean(List<Song> songs) {
        List<Song> clean = new ArrayList<>();
        for (Song song : songs) {
            if (!Explicit.inText(song.title) && !Explicit.inText(song.artist) && !isExplicit(song.uri)) {
                clean.add(song);
            }
        }
        return clean;
    }

    private boolean isExplicit(Uri uri) {
        Boolean known = opened.get(uri);
        if (known == null) {
            try (InputStream file = context.getContentResolver().openInputStream(uri)) {
                known = file == null || Explicit.inFile(file);
            } catch (IOException | RuntimeException e) {
                // Not remembered: the stick may only have been slow.
                Log.i(MainActivity.TAG, "not checked, so left out: " + uri + " " + e);
                return true;
            }
            opened.put(uri, known);
        }
        return known;
    }

    private synchronized List<Song> liked(List<Song> songs, boolean searching) {
        Map<String, Integer> artistLikes = perArtist(likes);
        Map<String, Integer> artistSkips = perArtist(skips);
        Map<Song, Integer> points = new HashMap<>();
        List<Song> picked = new ArrayList<>();
        for (Song song : songs) {
            String key = key(song.title, song.artist);
            boolean heart = likes.containsKey(key);
            int skipped = count(skips, key);
            if (heart || searching || skipped < REJECTED) {
                String artist = artist(key);
                points.put(song, (heart ? 100 : 0) - 4 * skipped + 3 * Math.min(MOST_OF_ARTIST, count(artistLikes, artist))
                        - Math.min(MOST_OF_ARTIST, count(artistSkips, artist)));
                picked.add(song);
            }
        }
        // Equal ones keep the order they had.
        Collections.sort(picked, (a, b) -> points.get(b) - points.get(a));
        return picked;
    }

    private static Map<String, Integer> perArtist(Map<String, Integer> songs) {
        Map<String, Integer> artists = new HashMap<>();
        for (Map.Entry<String, Integer> song : songs.entrySet()) {
            String artist = artist(song.getKey());
            if (!artist.isEmpty()) {
                artists.put(artist, count(artists, artist) + song.getValue());
            }
        }
        return artists;
    }

    private static int count(Map<String, Integer> all, String key) {
        Integer count = all.get(key);
        return count == null ? 0 : count;
    }

    synchronized boolean likes(String title, String artist) {
        return is(VITORIA) && likes.containsKey(key(title, artist));
    }

    /** Gives the heart, or takes it back. */
    synchronized void toggleLike(String title, String artist) {
        if (!is(VITORIA) || title.isEmpty()) {
            return;
        }
        String key = key(title, artist);
        if (likes.remove(key) == null) {
            likes.put(key, 1);
            skips.remove(key);
            taste.edit().putInt(LIKE + key, 1).remove(SKIP + key).apply();
        } else {
            taste.edit().remove(LIKE + key).apply();
        }
        Log.i(MainActivity.TAG, "vitoria " + (likes.containsKey(key) ? "likes " : "no longer likes ") + key);
    }

    /** Someone went on to the next song after so many milliseconds. */
    synchronized void skipped(String title, String artist, long after) {
        if (!is(VITORIA) || title.isEmpty() || after >= SKIP_MS) {
            return;
        }
        String key = key(title, artist);
        int count = count(skips, key) + 1;
        skips.put(key, count);
        taste.edit().putInt(SKIP + key, count).apply();
        Log.i(MainActivity.TAG, "vitoria skipped " + key + " (" + count + ")");
    }

    /** For what other apps play and list, where only the names and a mark of their own are known. */
    boolean blocks(String title, String artist, boolean marked) {
        return is(FAMILIA) && (marked || Explicit.inText(title) || Explicit.inText(artist));
    }

    /** By name, so that a stick in another port, or another player, still means the same song. */
    private static String key(String title, String artist) {
        return (Song.plain(title) + "|" + Song.plain(artist).replace('|', ' ')).replaceAll("\\p{Cntrl}", " ");
    }

    private static String artist(String key) {
        return key.substring(key.lastIndexOf('|') + 1);
    }
}
