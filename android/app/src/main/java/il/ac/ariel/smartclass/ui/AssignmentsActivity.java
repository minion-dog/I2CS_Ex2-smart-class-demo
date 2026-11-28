package il.ac.ariel.smartclass.ui;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;

import androidx.activity.result.ActivityResultCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.Nullable;

import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.ListenerRegistration;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

import il.ac.ariel.smartclass.R;
import il.ac.ariel.smartclass.core.Homework;
import il.ac.ariel.smartclass.data.Repo;

/**
 * Assignments for both roles (decision 28 Nov 2026, the same flow as the website).
 * Student: the deadline and the time left, the beginning of the assignment sheet, submit a
 * GitHub link and/or text files, then on time / late, the grade and the feedback. The full
 * sheet (PDF) and the AI check before submitting are on the website, one tap away.
 * Lecturer: the submissions with on time / late, a grade and feedback. A new assignment is
 * published from the website (upload the PDF, set the deadline). The lecturer has no AI for
 * homework: the check is the student's tool.
 */
public class AssignmentsActivity extends BaseActivity
{

    // ==========================================
    //             CONSTANTS & FIELDS
    // ==========================================

    /** Max total size of uploaded files (Firestore documents are limited to 1 MB). */
    private static final long MAX_UPLOAD_BYTES = 500 * 1024;

    /** Characters of the assignment sheet shown in the card (the full sheet is the PDF on the website). */
    private static final int SHEET_PREVIEW_CHARS = 300;

    /** Refilled by the live assignments list. */
    private LinearLayout listBox;

    /** Per-assignment submission listeners. */
    private final List<ListenerRegistration> subListeners = new ArrayList<ListenerRegistration>();

    /** Student: picks files to submit. */
    private ActivityResultLauncher<String[]> pickFiles;

    /** Student: files chosen for the assignment being submitted. */
    private final List<Map<String, Object>> chosenFiles = new ArrayList<Map<String, Object>>();

    // ==========================================
    //                   ENTRY
    // ==========================================

    /**
     * Builds the screen.
     * @param (Bundle) saved Saved state (unused).
     */
    @Override
    protected void onCreate(@Nullable Bundle saved)
    {
        super.onCreate(saved);
        LinearLayout col = Ui.screen(this);
        Ui.hero(col, getString(R.string.assignments), "");
        if (Repo.get().isLecturer())
        {
            Ui.text(col, getString(R.string.assignment_from_site));
            Ui.button(col, getString(R.string.open_website), new View.OnClickListener()
            {
                @Override
                public void onClick(View v)
                {
                    openSite(R.string.web_url);
                }
            });
        }
        else
        {
            pickFiles = registerForActivityResult(new ActivityResultContracts.OpenMultipleDocuments(),
                new ActivityResultCallback<List<Uri>>()
                {
                    @Override
                    public void onActivityResult(List<Uri> uris)
                    {
                        readFiles(uris);
                    }
                });
        }
        listBox = Ui.box(col);
        keep(Repo.get().listenAssignments(new Repo.Listener<List<DocumentSnapshot>>()
        {
            @Override
            public void onChange(List<DocumentSnapshot> list)
            {
                showAssignments(list);
            }
        }));
    }

    /** Removes the per-assignment listeners. */
    @Override
    protected void onDestroy()
    {
        clearSubListeners();
        super.onDestroy();
    }

    // ==========================================
    //              BUILD PIPELINE
    // ==========================================

    /**
     * Shows every assignment with its role-specific part.
     * @param (List&lt;DocumentSnapshot&gt;) list Assignments.
     */
    private void showAssignments(List<DocumentSnapshot> list)
    {
        clearSubListeners();
        listBox.removeAllViews();
        for (DocumentSnapshot a : list)
        {
            LinearLayout card = Ui.box(listBox);
            Ui.title(card, Repo.str(a, "title"));
            long due = Homework.dueMs(Repo.num(a, "dueAt"), Repo.str(a, "due"), TimeZone.getDefault());
            Ui.text(card, dueLine(due));
            String sheet = Homework.preview(Repo.str(a, "requirements"), SHEET_PREVIEW_CHARS);
            if (!sheet.isEmpty())
            {
                Ui.text(card, sheet);
            }
            if (Repo.get().isLecturer())
            {
                lecturerPart(card, a, due);
            }
            else
            {
                studentPart(card, a, due);
            }
        }
    }

    /**
     * Student: the way to the full sheet and the AI check, the submit form and the own result.
     * @param (LinearLayout) card Container.
     * @param (DocumentSnapshot) a Assignment.
     * @param (long) due Deadline in epoch milliseconds, 0 = none.
     */
    private void studentPart(LinearLayout card, final DocumentSnapshot a, final long due)
    {
        Ui.button(card, getString(R.string.sheet_and_check), new View.OnClickListener()
        {
            @Override
            public void onClick(View v)
            {
                openSite(R.string.web_student_url);
            }
        });
        final EditText repo = Ui.field(card, getString(R.string.repo_url));
        repo.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        Ui.button(card, getString(R.string.pick_files), new View.OnClickListener()
        {
            @Override
            public void onClick(View v)
            {
                pickFiles.launch(new String[] {"text/*", "application/octet-stream", "application/json", "application/xml"});
            }
        });
        Ui.button(card, getString(R.string.submit), new View.OnClickListener()
        {
            @Override
            public void onClick(View v)
            {
                String url = repo.getText().toString().trim();
                if (url.isEmpty() && chosenFiles.isEmpty())
                {
                    return;
                }
                if (!url.isEmpty() && !url.matches("(?i)^https?://.+"))
                {
                    Ui.toast(AssignmentsActivity.this, getString(R.string.repo_url) + ": https://…");
                    return;
                }
                Repo.get().submit(a.getId(), url, new ArrayList<Map<String, Object>>(chosenFiles), new Repo.Done<Void>()
                {
                    @Override
                    public void onDone(@Nullable Void v, @Nullable Exception error)
                    {
                        if (error != null)
                        {
                            Ui.toast(AssignmentsActivity.this, getString(R.string.error) + ": " + error.getMessage());
                        }
                    }
                });
                chosenFiles.clear();
                Ui.toast(AssignmentsActivity.this, getString(R.string.submitted));
            }
        });
        final LinearLayout mine = Ui.box(card);
        subListeners.add(Repo.get().listenMySubmission(a.getId(), new Repo.Listener<DocumentSnapshot>()
        {
            @Override
            public void onChange(DocumentSnapshot s)
            {
                mine.removeAllViews();
                if (!s.exists())
                {
                    return;
                }
                if (repo.getText().length() == 0)
                {
                    repo.setText(Repo.str(s, "repoUrl"));
                }
                long sent = sentAt(s);
                String head = "✓ " + getString(R.string.submitted) + " · " + Ui.when(sent) + timing(due, sent);
                if (s.getMetadata().hasPendingWrites())
                {
                    head = "⏳ " + head;
                }
                Ui.text(mine, head);
                if (s.get("grade") != null)
                {
                    Ui.text(mine, getString(R.string.grade) + ": " + s.get("grade"));
                }
                if (!Repo.str(s, "feedback").isEmpty())
                {
                    Ui.text(mine, getString(R.string.feedback) + ": " + Repo.str(s, "feedback"));
                }
            }
        }));
    }

    /**
     * Lecturer: the submissions with on time / late, the grade and the feedback.
     * @param (LinearLayout) card Container.
     * @param (DocumentSnapshot) a Assignment.
     * @param (long) due Deadline in epoch milliseconds, 0 = none.
     */
    private void lecturerPart(LinearLayout card, final DocumentSnapshot a, final long due)
    {
        Ui.title(card, getString(R.string.submissions));
        final LinearLayout subs = Ui.box(card);
        subListeners.add(Repo.get().listenSubmissions(a.getId(), new Repo.Listener<List<DocumentSnapshot>>()
        {
            @Override
            public void onChange(final List<DocumentSnapshot> list)
            {
                subs.removeAllViews();
                for (final DocumentSnapshot s : list)
                {
                    long sent = sentAt(s);
                    Ui.text(subs, Repo.str(s, "name") + " · " + Repo.str(s, "email") + " · " + Ui.when(sent) + timing(due, sent));
                    if (!Repo.str(s, "repoUrl").isEmpty())
                    {
                        Ui.text(subs, Repo.str(s, "repoUrl"));
                    }
                    LinearLayout row = Ui.row(AssignmentsActivity.this);
                    subs.addView(row);
                    final EditText grade = Ui.field(row, getString(R.string.grade));
                    grade.setInputType(InputType.TYPE_CLASS_NUMBER);
                    if (s.get("grade") != null)
                    {
                        grade.setText(String.valueOf(s.get("grade")));
                    }
                    final EditText feedback = Ui.field(subs, getString(R.string.feedback));
                    feedback.setText(Repo.str(s, "feedback"));
                    Ui.button(subs, getString(R.string.ok), new View.OnClickListener()
                    {
                        @Override
                        public void onClick(View v)
                        {
                            Map<String, Object> f = new HashMap<String, Object>();
                            String g = grade.getText().toString().trim();
                            if (g.isEmpty())
                            {
                                f.put("grade", null);
                            }
                            else
                            {
                                f.put("grade", Long.parseLong(g));
                            }
                            f.put("feedback", feedback.getText().toString().trim());
                            Repo.get().updateSubmission(a.getId(), s.getId(), f);
                            Ui.toast(AssignmentsActivity.this, getString(R.string.saved));
                        }
                    });
                }
            }
        }));
    }

    // ==========================================
    //             LOW-LEVEL HELPERS
    // ==========================================

    /**
     * Returns the line under an assignment's title: the deadline and how much time is left.
     * @param (long) due Deadline in epoch milliseconds, 0 = none.
     * @return (String) The line.
     */
    private String dueLine(long due)
    {
        if (due == 0)
        {
            return getString(R.string.no_due);
        }
        String line = getString(R.string.due) + ": " + Ui.when(due);
        long now = System.currentTimeMillis();
        if (now > due)
        {
            return line + " · " + getString(R.string.due_over);
        }
        long[] left = Homework.span(due - now);
        return line + " · " + getString(R.string.time_left, left[0], unitName(left[1]));
    }

    /**
     * Returns " · on time" or " · late by ..." for a submission ("" with no deadline).
     * @param (long) due Deadline in epoch milliseconds, 0 = none.
     * @param (long) sent When the submission arrived.
     * @return (String) The text to add after the time.
     */
    private String timing(long due, long sent)
    {
        if (due == 0 || sent == 0)
        {
            return "";
        }
        long late = Homework.lateBy(due, sent);
        if (late == 0)
        {
            return " · " + getString(R.string.on_time);
        }
        long[] by = Homework.span(late);
        return " · " + getString(R.string.late_by, by[0], unitName(by[1]));
    }

    /**
     * Returns the name of a unit of Homework.span.
     * @param (long) unit Homework.MINUTES, HOURS or DAYS.
     * @return (String) The unit in the screen's language.
     */
    private String unitName(long unit)
    {
        if (unit == Homework.MINUTES)
        {
            return getString(R.string.unit_minutes);
        }
        if (unit == Homework.HOURS)
        {
            return getString(R.string.unit_hours);
        }
        return getString(R.string.unit_days);
    }

    /**
     * Returns when a submission arrived: the server's time, or the phone's time while the
     * submission is still waiting to be sent.
     * @param (DocumentSnapshot) s Submission.
     * @return (long) Epoch milliseconds.
     */
    private static long sentAt(DocumentSnapshot s)
    {
        long server = Repo.time(s, "receivedAt");
        if (server > 0)
        {
            return server;
        }
        return Repo.num(s, "submittedAt");
    }

    /**
     * Opens a page of the website in the phone's browser.
     * @param (int) urlRes String resource with the address.
     */
    private void openSite(int urlRes)
    {
        try
        {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(getString(urlRes))));
        }
        catch (ActivityNotFoundException e)
        {
            Ui.toast(this, getString(R.string.error) + ": " + e.getMessage());
        }
    }

    /**
     * Reads the picked files as text (up to MAX_UPLOAD_BYTES in total).
     * @param (List&lt;Uri&gt;) uris Picked files.
     */
    private void readFiles(List<Uri> uris)
    {
        chosenFiles.clear();
        long total = 0;
        try
        {
            for (Uri u : uris)
            {
                InputStream in = getContentResolver().openInputStream(u);
                if (in == null)
                {
                    continue;
                }
                byte[] bytes;
                try
                {
                    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n = in.read(buf);
                    while (n > 0)
                    {
                        out.write(buf, 0, n);
                        n = in.read(buf);
                    }
                    bytes = out.toByteArray();
                }
                finally
                {
                    in.close();
                }
                total += bytes.length;
                if (total > MAX_UPLOAD_BYTES)
                {
                    chosenFiles.clear();
                    Ui.toast(this, getString(R.string.files_too_big));
                    return;
                }
                Map<String, Object> f = new HashMap<String, Object>();
                f.put("name", displayName(u));
                f.put("text", new String(bytes, StandardCharsets.UTF_8));
                chosenFiles.add(f);
            }
            Ui.toast(this, chosenFiles.size() + " ✓");
        }
        catch (IOException e)
        {
            Ui.toast(this, getString(R.string.error) + ": " + e.getMessage());
        }
    }

    /**
     * Returns the file name of a picked document.
     * @param (Uri) u Document.
     * @return (String) File name.
     */
    private String displayName(Uri u)
    {
        Cursor c = getContentResolver().query(u, null, null, null, null);
        if (c == null)
        {
            return u.getLastPathSegment();
        }
        try
        {
            int col = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
            if (col >= 0 && c.moveToFirst())
            {
                return c.getString(col);
            }
            return u.getLastPathSegment();
        }
        finally
        {
            c.close();
        }
    }

    /** Removes the submission listeners. */
    private void clearSubListeners()
    {
        for (ListenerRegistration r : subListeners)
        {
            r.remove();
        }
        subListeners.clear();
    }
}
