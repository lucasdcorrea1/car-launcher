package dev.lucas.mestrelauncher;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.cert.CertificateFactory;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;

/**
 * Finds newer versions in the GitHub releases of the project. Nothing is downloaded or installed without
 * a tap, and only an APK of this same app, newer and signed with the same key, ever reaches the installer.
 */
class Updater {
    private static final String ASSET = "Lancer.apk";
    private static final String INSTALL_RESULT = "dev.lucas.mestrelauncher.INSTALL_RESULT";
    private static final int MAX_ANSWER_BYTES = 1 << 20;
    private static final long MAX_APK_BYTES = 150L << 20;
    private static final int TIMEOUT_MS = 20_000;

    private static final class Release {
        String version;
        String url;
        String sha256;
        long size;
    }

    private final MainActivity activity;
    private final PackageManager packages;
    private final File apk;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Release found;

    private final BroadcastReceiver installResult = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                try {
                    activity.startActivity(confirm);
                } catch (RuntimeException e) {
                    Log.w(MainActivity.TAG, "no installer screen", e);
                    report("failed");
                }
            } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                report("cancelled");
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                Log.w(MainActivity.TAG, "install failed: " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                report("failed");
            }
        }
    };

    Updater(MainActivity activity) {
        this.activity = activity;
        this.packages = activity.getPackageManager();
        this.apk = new File(activity.getCacheDir(), "update.apk");
        // The permission is ours alone, so no other app can send a fake result with an intent inside.
        activity.registerReceiver(installResult, new IntentFilter(INSTALL_RESULT), INSTALL_RESULT, null);
    }

    void close() {
        activity.unregisterReceiver(installResult);
        worker.shutdownNow();
    }

    void check() {
        worker.execute(() -> {
            try {
                found = latest();
                if (found == null) {
                    report("none");
                } else if (!isNewer(found.version, own(0).versionName)) {
                    apk.delete();
                    report("current");
                } else {
                    report(isReady() ? "ready" : "available");
                }
            } catch (Exception e) {
                Log.i(MainActivity.TAG, "update check failed: " + e);
                report("offline");
            }
        });
    }

    void download() {
        worker.execute(() -> {
            if (found == null) {
                report("offline");
                return;
            }
            try {
                fetch(found);
            } catch (Exception e) {
                Log.w(MainActivity.TAG, "update download failed: " + e);
                apk.delete();
                report("interrupted");
                return;
            }
            String problem = problem(found);
            if (problem == null) {
                report("ready");
            } else {
                Log.w(MainActivity.TAG, "update refused: " + problem);
                apk.delete();
                report("refused");
            }
        });
    }

    void install() {
        worker.execute(() -> {
            if (found == null || !isReady()) {
                report("failed");
                return;
            }
            PackageInstaller installer = packages.getPackageInstaller();
            int id = -1;
            try {
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                id = installer.createSession(params);
                try (PackageInstaller.Session session = installer.openSession(id)) {
                    try (InputStream in = new FileInputStream(apk);
                            OutputStream out = session.openWrite(ASSET, 0, apk.length())) {
                        copy(in, out, null, 0);
                        session.fsync(out);
                    }
                    session.commit(PendingIntent.getBroadcast(activity, id,
                            new Intent(INSTALL_RESULT).setPackage(activity.getPackageName()),
                            PendingIntent.FLAG_UPDATE_CURRENT).getIntentSender());
                }
            } catch (IOException | RuntimeException e) {
                Log.w(MainActivity.TAG, "install failed", e);
                if (id != -1) {
                    try {
                        installer.abandonSession(id);
                    } catch (RuntimeException ignored) {
                        // Already gone.
                    }
                }
                report("failed");
            }
        });
    }

    /** Null when nothing was published yet. GitHub leaves drafts and pre-releases out of this address. */
    private Release latest() throws IOException, JSONException {
        HttpURLConnection connection = connect(activity.getString(R.string.update_feed));
        try {
            if (connection.getResponseCode() == HttpURLConnection.HTTP_NOT_FOUND) {
                return null;
            }
            ByteArrayOutputStream answer = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[8192];
                for (int read; (read = in.read(buffer)) != -1; ) {
                    answer.write(buffer, 0, read);
                    if (answer.size() > MAX_ANSWER_BYTES) {
                        throw new IOException("answer too long");
                    }
                }
            }
            JSONObject json = new JSONObject(answer.toString("UTF-8"));
            JSONArray assets = json.getJSONArray("assets");
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.getJSONObject(i);
                String url = asset.getString("browser_download_url");
                if (asset.getString("name").equals(ASSET)
                        && url.startsWith(activity.getString(R.string.update_downloads))) {
                    Release release = new Release();
                    release.version = json.getString("tag_name").replaceFirst("^v", "");
                    release.url = url;
                    release.size = asset.getLong("size");
                    String digest = asset.optString("digest");
                    release.sha256 = digest.startsWith("sha256:") ? digest.substring(7) : null;
                    return release;
                }
            }
            return null;
        } finally {
            connection.disconnect();
        }
    }

    private void fetch(Release release) throws IOException {
        if (release.size <= 0 || release.size > MAX_APK_BYTES) {
            throw new IOException("unexpected size " + release.size);
        }
        HttpURLConnection connection = connect(release.url);
        try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
            copy(in, out, release.version, release.size);
        } finally {
            connection.disconnect();
        }
        if (apk.length() != release.size) {
            throw new IOException("got " + apk.length() + " of " + release.size + " bytes");
        }
    }

    private void copy(InputStream in, OutputStream out, String version, long size) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long done = 0;
        int shown = -1;
        for (int read; (read = in.read(buffer)) != -1; ) {
            out.write(buffer, 0, read);
            done += read;
            if (version == null) {
                continue;
            }
            if (done > size) {
                throw new IOException("more than " + size + " bytes");
            }
            int percent = (int) (done * 100 / size);
            if (percent != shown) {
                shown = percent;
                activity.callPage("onUpdate", "downloading", version, String.valueOf(percent));
            }
        }
    }

    private HttpURLConnection connect(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        if (Build.VERSION.SDK_INT < 25 && connection instanceof HttpsURLConnection) {
            ((HttpsURLConnection) connection).setSSLSocketFactory(socketsForOldAndroid());
        }
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        connection.setRequestProperty("User-Agent", "car-launcher");
        return connection;
    }

    /** GitHub uses certificates of Let's Encrypt, whose roots Android only knows since 7.1. */
    private SSLSocketFactory socketsForOldAndroid() throws IOException {
        try {
            KeyStore system = KeyStore.getInstance("AndroidCAStore");
            system.load(null);
            KeyStore roots = KeyStore.getInstance(KeyStore.getDefaultType());
            roots.load(null);
            for (String alias : Collections.list(system.aliases())) {
                roots.setCertificateEntry(alias, system.getCertificate(alias));
            }
            CertificateFactory reader = CertificateFactory.getInstance("X.509");
            for (int root : new int[] {R.raw.isrg_root_x1, R.raw.isrg_root_x2}) {
                try (InputStream in = activity.getResources().openRawResource(root)) {
                    roots.setCertificateEntry("isrg" + root, reader.generateCertificate(in));
                }
            }
            TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            trust.init(roots);
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, trust.getTrustManagers(), null);
            return context.getSocketFactory();
        } catch (GeneralSecurityException e) {
            throw new IOException(e);
        }
    }

    private boolean isReady() {
        return apk.exists() && problem(found) == null;
    }

    /** Why the downloaded file must not be installed, or null when it is fine. */
    private String problem(Release release) {
        try {
            if (release.sha256 != null && !release.sha256.equalsIgnoreCase(sha256(apk))) {
                return "checksum differs from the one on GitHub";
            }
            PackageInfo mine = own(PackageManager.GET_SIGNATURES);
            PackageInfo other = packages.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
            if (other == null) {
                return "not an APK this Android can read";
            }
            if (!other.packageName.equals(mine.packageName)) {
                return "it is another app: " + other.packageName;
            }
            if (other.versionCode <= mine.versionCode) {
                return "version code " + other.versionCode + " is not newer than " + mine.versionCode;
            }
            if (other.signatures == null || other.signatures.length == 0 || !signers(other).equals(signers(mine))) {
                return "signed with another key";
            }
            return null;
        } catch (IOException | NoSuchAlgorithmException | PackageManager.NameNotFoundException e) {
            return e.toString();
        }
    }

    private static HashSet<Signature> signers(PackageInfo info) {
        return new HashSet<>(Arrays.asList(info.signatures));
    }

    private PackageInfo own(int flags) throws PackageManager.NameNotFoundException {
        return packages.getPackageInfo(activity.getPackageName(), flags);
    }

    private static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            for (int read; (read = in.read(buffer)) != -1; ) {
                digest.update(buffer, 0, read);
            }
        }
        StringBuilder text = new StringBuilder();
        for (byte b : digest.digest()) {
            text.append(String.format("%02x", b));
        }
        return text.toString();
    }

    /** Compares number by number, so that 1.10 comes after 1.9. */
    static boolean isNewer(String version, String than) {
        String[] left = version.split("\\.");
        String[] right = than.split("\\.");
        for (int i = 0; i < Math.max(left.length, right.length); i++) {
            int difference = number(left, i) - number(right, i);
            if (difference != 0) {
                return difference > 0;
            }
        }
        return false;
    }

    private static int number(String[] parts, int index) {
        try {
            return index < parts.length ? Integer.parseInt(parts[index]) : 0;
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private void report(String state) {
        activity.callPage("onUpdate", state, found == null ? "" : found.version, "");
    }
}
