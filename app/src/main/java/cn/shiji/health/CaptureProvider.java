package cn.shiji.health;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.UUID;

/** Gives the external camera a temporary grant to exactly one precreated output file. */
public final class CaptureProvider extends ContentProvider {
    private static final String AUTHORITY = "cn.shiji.health.capture";

    static Uri create(Context context) throws IOException {
        File directory = new File(context.getCacheDir(), "meal-camera");
        if (!directory.isDirectory() && !directory.mkdir()) throw new IOException("Camera cache unavailable");
        // Clean a capture left behind if Android killed the process without delivering a result.
        File[] old = directory.listFiles();
        long yesterday = System.currentTimeMillis() - 86_400_000L;
        if (old != null) for (File file : old) {
            if (file.lastModified() < yesterday) file.delete();
        }
        File file = new File(directory, UUID.randomUUID() + ".jpg");
        if (!file.createNewFile()) throw new IOException("Cannot create capture");
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(file.getName()).build();
    }

    private static File file(Context context, Uri uri) {
        String name = uri.getLastPathSegment();
        if (!"content".equals(uri.getScheme()) || !AUTHORITY.equals(uri.getAuthority())
                || uri.getPathSegments().size() != 1 || name == null
                || !name.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg")) {
            throw new IllegalArgumentException("Invalid capture URI");
        }
        return new File(new File(context.getCacheDir(), "meal-camera"), name);
    }

    static void discard(Context context, Uri uri) {
        if (uri != null) file(context, uri).delete();
    }

    @Override public boolean onCreate() { return true; }

    @Override public String getType(Uri uri) {
        file(getContext(), uri);
        return "image/jpeg";
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File target = file(getContext(), uri);
        if (!target.isFile()) throw new FileNotFoundException("Expired capture");
        int flags = ParcelFileDescriptor.parseMode(mode) & ~ParcelFileDescriptor.MODE_CREATE;
        return ParcelFileDescriptor.open(target, flags);
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs,
                                  String sortOrder) {
        File target = file(getContext(), uri);
        String[] columns = projection == null
                ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        MatrixCursor cursor = new MatrixCursor(columns);
        Object[] values = new Object[columns.length];
        for (int i = 0; i < columns.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) values[i] = target.getName();
            if (OpenableColumns.SIZE.equals(columns[i])) values[i] = target.length();
        }
        cursor.addRow(values);
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
}
