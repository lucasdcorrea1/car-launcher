package dev.lucas.mestrelauncher;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.PushbackInputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Whether a song is not for the whole family: by its names, and by what its file says about itself, which is the
 * mark the music stores write (ITUNESADVISORY, or "rtng" in MP4) and the lyrics. A song that says nothing passes.
 */
final class Explicit {
    private static final int MAX_TEXT = 256 * 1024;
    private static final int OGG_HEAD = 64 * 1024;
    private static final int MAX_DEPTH = 6;
    private static final String MARK = "ITUNESADVISORY";
    private static final Charset LATIN = StandardCharsets.ISO_8859_1;

    // Whole words, already without accents and capitals. Words with an innocent use stay out.
    private static final Pattern WORDS = Pattern.compile("(?<![a-z0-9])(?:"
            + "explicit[ao]?s?|proibidao|proibidoes"
            + "|puta|putas|puto|putos|putaria|putarias|puteiro|caralho|caralhos|porra|buceta|bucetas|boceta|xoxota|xota|xereca"
            + "|piroca|pirocas|foder|foda|fodase|fode|fodendo|fodi|cu|cuzao|arrombad[ao]|vadia|vadias"
            + "|vagabunda|vagabundas|rapariga|raparigas|piriguete|safadeza|sacanagem|sentadao|rabetao|raba|bunda|bundao|peitao"
            + "|gozar|gozando|gozei|transar|transando|trepar|trepando|boquete|punheta|siririca|sexo|sexual|tesao|maconha|cocaina"
            + "|merda|mierda|culo|verga|cabron|pendej[ao]|ching[ao]\\w*"
            + "|(?:mother)?fuck\\w*|mothafuck\\w*|shit\\w*|bullshit|bitch\\w*|pussy|my dick|dicks|dickhead|asshole|nigg(?:a|as|az|er|ers)"
            + "|whore|whores|slut|sluts|slutty|sex|porn\\w*|cocaine"
            + "|f[u*#@][*#@]k\\w*|f[*#@]ck\\w*|sh[*#@!]t|b[*#@!]tch|p[*#@]rra|p[*#@]ta|c[*#@]ralho"
            + ")(?![a-z0-9])|[(\\[]e[)\\]]|\\x{1F174}");

    private Explicit() {
    }

    static boolean inText(String text) {
        return WORDS.matcher(Song.plain(text)).find();
    }

    /** Reads only the tags. Closes the file. */
    static boolean inFile(InputStream file) throws IOException {
        try (PushbackInputStream in = new PushbackInputStream(file, 12)) {
            byte[] head = some(in, 12);
            in.unread(head);
            String start = new String(head, LATIN);
            DataInputStream data = new DataInputStream(in);
            if (start.startsWith("ID3")) {
                return id3(data);
            } else if (start.startsWith("ftyp", 4)) {
                return mp4(data, Long.MAX_VALUE, 0);
            } else if (start.startsWith("fLaC")) {
                return flac(data);
            } else if (start.startsWith("OggS")) {
                return new String(some(data, OGG_HEAD), LATIN).toUpperCase(Locale.ROOT).contains(MARK + "=1");
            }
            return false;
        } catch (EOFException e) {
            // Cut short or damaged: nothing more to learn from it.
            return false;
        }
    }

    private static boolean id3(DataInputStream in) throws IOException {
        skip(in, 3);
        int version = in.readUnsignedByte();
        in.readUnsignedByte();
        int flags = in.readUnsignedByte();
        long left = sevenBits(in.readInt());
        if (version > 2 && (flags & 0x40) != 0) {
            int size = in.readInt();
            long rest = version > 3 ? sevenBits(size) - 4 : size;
            skip(in, rest);
            left -= rest + 4;
        }
        int nameLength = version > 2 ? 4 : 3;
        int header = version > 2 ? 10 : 6;
        while (left > header) {
            String name = new String(exactly(in, nameLength), LATIN);
            if (name.charAt(0) == 0) {
                return false;
            }
            long size;
            if (version > 2) {
                int raw = in.readInt();
                size = version > 3 ? sevenBits(raw) : raw;
                in.readUnsignedShort();
            } else {
                size = (in.readUnsignedByte() << 16) | in.readUnsignedShort();
            }
            left -= header + size;
            if (size < 0 || left < 0) {
                return false;
            }
            // Texts are T..., lyrics are USLT or ULT.
            boolean lyrics = name.equals("USLT") || name.equals("ULT");
            if (size < 2 || size > MAX_TEXT || !(lyrics || name.startsWith("T"))) {
                skip(in, size);
            } else if (says(id3Text(exactly(in, (int) size), lyrics ? 4 : 1))) {
                return true;
            }
        }
        return false;
    }

    private static String id3Text(byte[] frame, int from) {
        Charset charset = frame[0] == 1 ? StandardCharsets.UTF_16 : frame[0] == 2 ? StandardCharsets.UTF_16BE
                : frame[0] == 3 ? StandardCharsets.UTF_8 : LATIN;
        // "name NUL value"; in UTF-16 the value starts with a byte order mark of its own.
        return from >= frame.length ? "" : new String(frame, from, frame.length - from, charset)
                .replace("\uFEFF", "").replace('\0', '=');
    }

    private static boolean mp4(DataInputStream in, long left, int depth) throws IOException {
        while (left >= 8) {
            long size = in.readInt() & 0xFFFFFFFFL;
            String name = new String(exactly(in, 4), LATIN);
            long body = size - 8;
            if (size == 1) {
                size = in.readLong();
                body = size - 16;
            }
            left -= size;
            if (body < 0) {
                return false;
            }
            if (name.equals("ilst")) {
                return items(in, body);
            }
            if (depth < MAX_DEPTH && (name.equals("moov") || name.equals("udta") || name.equals("meta"))) {
                if (name.equals("meta")) {
                    skip(in, 4);
                    body -= 4;
                }
                if (mp4(in, body, depth + 1)) {
                    return true;
                }
            } else {
                skip(in, body);
            }
        }
        return false;
    }

    private static boolean items(DataInputStream in, long left) throws IOException {
        while (left >= 8) {
            long size = in.readInt() & 0xFFFFFFFFL;
            String name = new String(exactly(in, 4), LATIN);
            left -= size;
            if (size < 8) {
                return false;
            }
            // Inside: size, "data", kind and language, 16 bytes in all, and then the value.
            boolean rating = name.equals("rtng");
            boolean text = name.charAt(0) == 0xA9 || name.equals("aART");
            if (!(rating || text) || size < 25 || size > MAX_TEXT) {
                skip(in, size - 8);
                continue;
            }
            byte[] value = exactly(in, (int) size - 8);
            // 4 is how old files say explicit.
            if (rating ? value[16] == 1 || value[16] == 4
                    : says(new String(value, 16, value.length - 16, StandardCharsets.UTF_8))) {
                return true;
            }
        }
        return false;
    }

    private static boolean flac(DataInputStream in) throws IOException {
        skip(in, 4);
        boolean last = false;
        while (!last) {
            int kind = in.readUnsignedByte();
            last = (kind & 0x80) != 0;
            int size = (in.readUnsignedByte() << 16) | in.readUnsignedShort();
            if ((kind & 0x7F) == 4) {
                return notes(new DataInputStream(new ByteArrayInputStream(exactly(in, size))));
            }
            skip(in, size);
        }
        return false;
    }

    private static boolean notes(DataInputStream in) throws IOException {
        skip(in, Integer.reverseBytes(in.readInt()));
        for (int count = Integer.reverseBytes(in.readInt()); count > 0; count--) {
            int length = Integer.reverseBytes(in.readInt());
            if (length < 0 || length > in.available()) {
                return false;
            }
            if (says(new String(exactly(in, length), StandardCharsets.UTF_8))) {
                return true;
            }
        }
        return false;
    }

    /** One text of the tags: "name=value", or only the value. */
    private static boolean says(String text) {
        if (text.regionMatches(true, 0, MARK + "=", 0, MARK.length() + 1)) {
            String value = text.substring(MARK.length() + 1).replace("=", "").trim();
            return value.equals("1") || value.equals("4");
        }
        return inText(text);
    }

    private static long sevenBits(int raw) {
        return (raw & 0x7F) | (raw & 0x7F00) >> 1 | (raw & 0x7F0000) >> 2 | (raw & 0x7F000000) >> 3;
    }

    private static byte[] exactly(DataInputStream in, int length) throws IOException {
        byte[] bytes = new byte[length];
        in.readFully(bytes);
        return bytes;
    }

    private static byte[] some(InputStream in, int most) throws IOException {
        byte[] bytes = new byte[most];
        int length = 0;
        while (length < most) {
            int read = in.read(bytes, length, most - length);
            if (read <= 0) {
                break;
            }
            length += read;
        }
        return Arrays.copyOf(bytes, length);
    }

    private static void skip(InputStream in, long length) throws IOException {
        while (length > 0) {
            long done = in.skip(length);
            if (done <= 0) {
                if (in.read() < 0) {
                    throw new EOFException();
                }
                done = 1;
            }
            length -= done;
        }
    }
}
