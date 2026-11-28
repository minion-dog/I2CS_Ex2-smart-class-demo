package il.ac.ariel.smartclass.core;

import java.util.Calendar;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Homework rules the screens share (the same rules as web/js/core/assignments.js, so the
 * website and the app always agree): when the deadline is, whether a submission was on
 * time or late, and a length of time as one rounded number with a unit.
 *
 * Decision (28 Nov 2026): the lecturer publishes an assignment from the website (a PDF
 * and a deadline). The AI check belongs to the student, before submitting, and it runs on
 * the website. The app shows the deadline, takes the submission and shows on time / late,
 * the grade and the feedback.
 */
public final class Homework
{

    // ==========================================
    //             CONSTANTS & FIELDS
    // ==========================================

    /** Unit of {@link #span(long)}: minutes. */
    public static final int MINUTES = 0;

    /** Unit of {@link #span(long)}: hours. */
    public static final int HOURS = 1;

    /** Unit of {@link #span(long)}: days. */
    public static final int DAYS = 2;

    /** A deadline that is only a date counts until this hour of that day. */
    private static final int END_HOUR = 23;

    /** A deadline that is only a date counts until this minute of that day. */
    private static final int END_MINUTE = 59;

    /** Milliseconds in a minute. */
    private static final double MINUTE_MS = 60000.0;

    /** Under this many minutes the label is in minutes. */
    private static final long MINUTES_LIMIT = 60;

    /** Under this many hours the label is in hours. */
    private static final long HOURS_LIMIT = 48;

    /** A date as the website stores it. */
    private static final Pattern DATE = Pattern.compile("^(\\d{4})-(\\d{2})-(\\d{2})$");

    /** Not instantiable. */
    private Homework()
    {
    }

    // ==========================================
    //                   ENTRY
    // ==========================================

    /**
     * Returns the deadline of an assignment. New assignments keep the exact time (dueAt);
     * old ones keep only a date, which counts until the end of that day.
     * @param (long) dueAt Deadline in epoch milliseconds, 0 when missing.
     * @param (String) due Date as "YYYY-MM-DD", may be empty or null.
     * @param (TimeZone) zone The phone's time zone (for a date-only deadline).
     * @return (long) Epoch milliseconds, or 0 when there is no deadline.
     */
    public static long dueMs(long dueAt, String due, TimeZone zone)
    {
        if (dueAt > 0)
        {
            return dueAt;
        }
        if (due == null)
        {
            return 0;
        }
        Matcher m = DATE.matcher(due.trim());
        if (!m.matches())
        {
            return 0;
        }
        Calendar c = Calendar.getInstance(zone);
        c.clear();
        c.set(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)) - 1, Integer.parseInt(m.group(3)),
            END_HOUR, END_MINUTE, 0);
        return c.getTimeInMillis();
    }

    /**
     * Returns how late a submission is.
     * @param (long) due Deadline in epoch milliseconds, 0 = no deadline.
     * @param (long) sentAt When the submission arrived, 0 = unknown.
     * @return (long) Milliseconds after the deadline; 0 = on time, no deadline or unknown.
     */
    public static long lateBy(long due, long sentAt)
    {
        if (due == 0 || sentAt == 0 || sentAt <= due)
        {
            return 0;
        }
        return sentAt - due;
    }

    /**
     * Turns a length of time into one rounded number and a unit, for labels such as
     * "late by 3 hours" or "35 hours left".
     * @param (long) ms Length in milliseconds.
     * @return (long[]) {number, unit} where unit is MINUTES, HOURS or DAYS.
     */
    public static long[] span(long ms)
    {
        long minutes = Math.max(1, Math.round(ms / MINUTE_MS));
        if (minutes < MINUTES_LIMIT)
        {
            return new long[] {minutes, MINUTES};
        }
        long hours = Math.round(minutes / 60.0);
        if (hours < HOURS_LIMIT)
        {
            return new long[] {hours, HOURS};
        }
        return new long[] {Math.round(hours / 24.0), DAYS};
    }

    /**
     * Returns the beginning of a long text on one line (the assignment sheet can be many pages).
     * @param (String) text The text, may be null.
     * @param (int) max Characters kept.
     * @return (String) The beginning, with "…" when it was cut.
     */
    public static String preview(String text, int max)
    {
        if (text == null)
        {
            return "";
        }
        String line = text.trim().replaceAll("\\s+", " ");
        if (line.length() <= max)
        {
            return line;
        }
        return line.substring(0, max) + "…";
    }

}
