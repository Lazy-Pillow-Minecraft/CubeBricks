package com.cubebricks.mobile;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

final class ProjectWorkspace {
    private static final String BACKUP = ".cubebricks-backup";
    private final ContentResolver resolver;
    private final SharedPreferences preferences;
    private final int maxBytes;

    ProjectWorkspace(Context context, int maxBytes) {
        resolver = context.getContentResolver();
        preferences = context.getSharedPreferences("project-workspace", Context.MODE_PRIVATE);
        this.maxBytes = maxBytes;
    }

    void grant(Uri uri, int flags) {
        int access = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        if ((flags & access) != access) throw new SecurityException("需要項目資料夾的讀寫權限");
        resolver.takePersistableUriPermission(uri, access);
        preferences.edit().putString("folder", uri.toString()).apply();
    }

    Uri folder() {
        String stored = preferences.getString("folder", null);
        if (stored == null) return null;
        Uri uri = Uri.parse(stored);
        return resolver.getPersistedUriPermissions().stream()
                .anyMatch(permission -> uri.equals(permission.getUri()) && permission.isReadPermission()
                        && permission.isWritePermission()) ? uri : null;
    }

    JSONArray list() throws Exception {
        Uri tree = folder();
        JSONArray projects = new JSONArray();
        if (tree == null) return projects;
        for (ProjectFile file : files(tree)) projects.put(new JSONObject()
                .put("journalId", key(tree, file.name)).put("name", file.name.substring(0, file.name.length() - 8))
                .put("filePath", file.name).put("modifiedAt", file.modifiedAt));
        return projects;
    }

    JSONObject read(String projectKey) throws Exception {
        Uri tree = requireFolder();
        ProjectFile file = find(tree, projectKey);
        try (InputStream input = resolver.openInputStream(document(tree, file.id));
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            if (input == null) throw new IOException("無法讀取項目");
            byte[] buffer = new byte[16384];
            for (int count; (count = input.read(buffer)) != -1; ) {
                if (bytes.size() > maxBytes - count) throw new IOException("項目檔案過大");
                bytes.write(buffer, 0, count);
            }
            return new JSONObject().put("name", file.name)
                    .put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        }
    }

    String write(String projectKey, String name, String content) throws Exception {
        Uri tree = requireFolder();
        ProjectFile oldFile = projectKey.isEmpty() ? null : find(tree, projectKey);
        String filename = oldFile == null ? availableName(tree, name) : oldFile.name;
        if (content.length() > maxBytes) throw new IOException("項目檔案過大");
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > maxBytes) throw new IOException("項目檔案過大");
        Uri parent = document(tree, DocumentsContract.getTreeDocumentId(tree));
        Uri temporary = DocumentsContract.createDocument(resolver, parent, "application/octet-stream",
                "CubeBricks-" + UUID.randomUUID() + ".tmp");
        if (temporary == null) throw new IOException("無法在項目資料夾建立檔案");
        Uri backup = null;
        try {
            try (OutputStream output = resolver.openOutputStream(temporary, "wt")) {
                if (output == null) throw new IOException("無法寫入項目");
                output.write(bytes);
            }
            // Publish only a complete snapshot. A previous snapshot stays readable
            // under its backup name if Android closes the app during replacement.
            if (oldFile != null) {
                Uri old = document(tree, oldFile.id);
                if (oldFile.backup) backup = old;
                else {
                    deleteBackups(tree, oldFile);
                    backup = rename(old, filename + BACKUP);
                }
            }
            rename(temporary, filename);
            temporary = null;
            if (backup != null) deleteQuietly(backup);
            return key(tree, filename);
        } catch (Exception error) {
            if (backup != null && !oldFile.backup) {
                try { rename(backup, filename); } catch (Exception ignored) { /* Listed for recovery. */ }
            }
            throw error;
        } finally {
            if (temporary != null) deleteQuietly(temporary);
        }
    }

    boolean delete(String projectKey) throws Exception {
        Uri tree = requireFolder();
        ProjectFile file = find(tree, projectKey);
        deleteBackups(tree, file);
        return DocumentsContract.deleteDocument(resolver, document(tree, file.id));
    }

    private void deleteBackups(Uri tree, ProjectFile file) throws IOException {
        for (ProjectFile other : files(tree, true))
            if (other.backup && other.name.equals(file.name) && !other.id.equals(file.id)
                    && !DocumentsContract.deleteDocument(resolver, document(tree, other.id)))
                throw new IOException("無法清理先前的項目備份");
    }

    private List<ProjectFile> files(Uri tree) throws IOException { return files(tree, false); }

    private List<ProjectFile> files(Uri tree, boolean includeShadowedBackups) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        List<ProjectFile> result = new ArrayList<>();
        Set<String> published = new HashSet<>();
        try (Cursor rows = resolver.query(children, new String[] {Document.COLUMN_DOCUMENT_ID,
                Document.COLUMN_DISPLAY_NAME, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_MIME_TYPE}, null, null, null)) {
            if (rows == null) throw new IOException("無法讀取項目資料夾");
            while (rows.moveToNext()) {
                String name = rows.getString(1);
                if (name == null || Document.MIME_TYPE_DIR.equals(rows.getString(3))) continue;
                boolean backup = name.endsWith(BACKUP);
                if (backup) name = name.substring(0, name.length() - BACKUP.length());
                if (!name.toLowerCase(Locale.ROOT).endsWith(".cbmodel")) continue;
                if (!backup) published.add(name);
                result.add(new ProjectFile(rows.getString(0), name, rows.getLong(2), backup));
            }
        }
        if (!includeShadowedBackups) result.removeIf(file -> file.backup && published.contains(file.name));
        result.sort(Comparator.comparingLong((ProjectFile file) -> file.modifiedAt).reversed());
        return result;
    }

    private String availableName(Uri tree, String name) throws IOException {
        String base = name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").trim();
        if (base.isEmpty() || base.equals(".") || base.equals("..")) base = "untitled";
        Set<String> taken = new HashSet<>();
        for (ProjectFile file : files(tree)) taken.add(file.name.toLowerCase(Locale.ROOT));
        String candidate = base + ".cbmodel";
        for (int index = 2; taken.contains(candidate.toLowerCase(Locale.ROOT)); index++)
            candidate = base + " (" + index + ").cbmodel";
        return candidate;
    }

    private Uri requireFolder() throws IOException {
        Uri tree = folder();
        if (tree == null) throw new IOException("請先選擇項目資料夾");
        return tree;
    }

    private static String key(Uri tree, String name) {
        return tree + "|" + name;
    }

    private ProjectFile find(Uri tree, String projectKey) throws IOException {
        for (ProjectFile file : files(tree)) if (key(tree, file.name).equals(projectKey)) return file;
        throw new IOException("找不到項目檔案");
    }

    private Uri document(Uri tree, String id) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, id);
    }

    private Uri rename(Uri file, String name) throws IOException {
        Uri renamed = DocumentsContract.renameDocument(resolver, file, name);
        if (renamed == null) throw new IOException("無法更新項目檔名");
        return renamed;
    }

    private void deleteQuietly(Uri file) {
        try { DocumentsContract.deleteDocument(resolver, file); } catch (Exception ignored) { /* Best effort. */ }
    }

    private static final class ProjectFile {
        final String id;
        final String name;
        final long modifiedAt;
        final boolean backup;

        ProjectFile(String id, String name, long modifiedAt, boolean backup) {
            this.id = id;
            this.name = name;
            this.modifiedAt = modifiedAt;
            this.backup = backup;
        }
    }
}
