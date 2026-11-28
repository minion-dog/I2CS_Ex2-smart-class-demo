package il.ac.ariel.smartclass.core;

/**
 * The text we send to the AI (the same summary prompt as
 * web/js/ai/prompts.js, so the website and the app give the same kind of summary).
 * The homework check is the student's tool and runs on the website, so it has no prompt here.
 */
public final class Prompts
{

    // ==========================================
    //             CONSTANTS & FIELDS
    // ==========================================

    /** Characters of transcript sent (~ a 3-hour lecture). */
    public static final int TRANSCRIPT_CHARS = 200000;

    /** Not instantiable. */
    private Prompts()
    {
    }

    // ==========================================
    //                   ENTRY
    // ==========================================

    /**
     * Builds the system and user messages for a lecture summary.
     * @param (String) title Lecture name.
     * @param (String) transcript Full text.
     * @param (boolean) english True for an English summary, false for Hebrew.
     * @return (String[]) {system, user}.
     */
    public static String[] summary(String title, String transcript, boolean english)
    {
        String lang = "Hebrew";
        if (english)
        {
            lang = "English";
        }
        String text = transcript.substring(0, Math.min(TRANSCRIPT_CHARS, transcript.length()));
        String system = "You summarise university lectures for students. Write in " + lang + ". "
            + "Structure: 1) the main topics as short headings, 2) key definitions and formulas, "
            + "3) examples the lecturer gave, 4) what to review before next time. "
            + "Use only what is in the transcript; if something is unclear, say so instead of guessing.";
        return new String[] {system, "Lecture: " + title + "\n\nTranscript:\n" + text};
    }

}
