package dev.lucas.mestrelauncher;

import android.Manifest;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.Log;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** The music files of the device: what Android has listed, and what it left out on USB sticks and cards. Never on the main thread. */
class Library {
    private static final int MAX_DEPTH = 6;
    private static final int MAX_FILES = 5000;
    /** A slow stick must not keep the search running forever. */
    private static final long MAX_WALK_MS = 15_000;
    private static final String UNKNOWN = "<unknown>";
    private static final Pattern MUSIC = Pattern.compile(".*\\.(mp3|m4a|aac|flac|ogg|opus|wav|wma)");

    private final Context context;
    private volatile List<Song> songs = Collections.emptyList();

    Library(Context context) {
        this.context = context;
    }

    boolean allowed() {
        return Build.VERSION.SDK_INT < 23
                || context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    List<Song> songs() {
        return songs;
    }

    List<Song> find(String query) {
        String plain = Song.plain(query);
        if (plain.isEmpty()) {
            return songs;
        }
        List<Song> found = new ArrayList<>();
        for (Song song : songs) {
            if (song.matches(plain)) {
                found.add(song);
            }
        }
        return found;
    }

    /** Quick: only asks Android for its list. */
    List<Song> load() {
        if (allowed()) {
            songs = listed(new HashSet<>());
        }
        return songs;
    }

    /** Slow: also looks through sticks and cards. */
    List<Song> loadAll() {
        if (allowed()) {
            Set<String> known = new HashSet<>();
            List<Song> found = listed(known);
            walkAll(found, known);
            songs = found;
        }
        return songs;
    }

    private List<Song> listed(Set<String> paths) {
        List<Song> found = new ArrayList<>();
        String[] columns = {MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST,
                MediaStore.Audio.Media.DURATION, MediaStore.Audio.Media.DATA};
        try (Cursor rows = context.getContentResolver().query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, columns,
                MediaStore.Audio.Media.IS_MUSIC + " != 0", null, MediaStore.Audio.Media.TITLE + " COLLATE NOCASE")) {
            while (rows != null && rows.moveToNext()) {
                String path = rows.getString(4);
                String artist = rows.getString(2);
                if (path != null) {
                    paths.add(path);
                }
                found.add(new Song(ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, rows.getLong(0)),
                        rows.getString(1) == null ? name(path) : rows.getString(1),
                        artist == null || artist.equals(UNKNOWN) ? "" : artist, rows.getLong(3)));
            }
        } catch (RuntimeException e) {
            Log.w(MainActivity.TAG, "songs not listed", e);
        }
        return found;
    }

    private void walkAll(List<Song> found, Set<String> known) {
        long end = SystemClock.elapsedRealtime() + MAX_WALK_MS;
        Set<String> visited = new HashSet<>();
        // The main storage is listed by Android itself, except on devices whose list stays empty.
        File main = Environment.getExternalStorageDirectory();
        boolean listed = !known.isEmpty();
        visited.add(real(main));
        visited.add(real(new File("/storage/self")));
        visited.add(real(new File("/storage/emulated")));
        List<Song> extra = new ArrayList<>();
        for (String parent : new String[] {"/storage", "/mnt"}) {
            File[] places = new File(parent).listFiles();
            for (File place : places == null ? new File[0] : places) {
                boolean outside = parent.equals("/storage") || place.getName().toLowerCase(Locale.ROOT).matches(".*(usb|udisk|sd|ext).*");
                if (outside && place.isDirectory()) {
                    walk(place, 0, end, visited, known, extra);
                }
            }
        }
        if (!listed) {
            visited.remove(real(main));
            walk(main, 0, end, visited, known, extra);
        }
        Collections.sort(extra, (a, b) -> a.title.compareToIgnoreCase(b.title));
        found.addAll(extra);
    }

    private void walk(File folder, int depth, long end, Set<String> visited, Set<String> known, List<Song> extra) {
        if (depth > MAX_DEPTH || extra.size() >= MAX_FILES || SystemClock.elapsedRealtime() > end || !visited.add(real(folder))) {
            return;
        }
        File[] files = folder.listFiles();
        if (files == null) {
            return;
        }
        for (File file : files) {
            String name = file.getName();
            if (name.startsWith(".")) {
                continue;
            }
            if (isMusic(name)) {
                if (known.add(file.getPath())) {
                    extra.add(new Song(Uri.fromFile(file), name(name), folder.getName(), 0));
                }
            } else if (!name.equals("Android") && file.isDirectory()) {
                walk(file, depth + 1, end, visited, known, extra);
            }
        }
    }

    private static boolean isMusic(String name) {
        return MUSIC.matcher(name.toLowerCase(Locale.ROOT)).matches();
    }

    private static String name(String path) {
        if (path == null) {
            return "";
        }
        String name = path.substring(path.lastIndexOf('/') + 1);
        return name.lastIndexOf('.') > 0 ? name.substring(0, name.lastIndexOf('.')) : name;
    }

    private static String real(File file) {
        try {
            return file.getCanonicalPath();
        } catch (IOException e) {
            return file.getPath();
        }
    }
}
