# Ticketempo

Browser extension for Azure DevOps work items. It fills planned dates and hours, and drafts descriptions, acceptance criteria and comments with Gemini.

## Install

1. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
2. Choose **Load unpacked** and select this folder.
3. Add your Gemini key (see below), then refresh Azure DevOps.

## Gemini key

Create a key at https://aistudio.google.com/apikey and put it in a `.env` file in this folder:

```
GEMINI_API_KEY=your_key
```

`.env` is git-ignored. Check the key with `node test-key.js`, or use **Test key** in the panel.

## Use

Click **Fill dates** on any Azure DevOps page.

### This task

Pick days, total hours, completed hours and a start date, then fill the fields you tick or press **Set** on one field. Start and end times are random working-hour times. Planned dates never land on a Saturday or Sunday; they roll forward to Monday. **Save** clicks the work item's own Save button.

### My active items

Scans your Active work items, follows their parents and children, and drafts changes. Nothing is written until you tick items and press **Apply**.

- **Scan specific item IDs**: type one or more IDs (for example `32678, 32674`) or press **Use open item** to take the ID from the page address. Only those items are scanned, whatever their type, state or assignee, and the type chips are ignored. Everything else works the same, including the parent and child context and the pre-apply guards.
- **Update only these types**: Task, User Story, Feature, Bug, Epic (Task is the default).
- **Polish my last comment**: edits only your own last comment so it is 2 to 5 short bullet points with correct grammar. A comment that is not in bullets is converted. A comment that is already 2 to 5 correct bullets is left alone. It is also skipped if it was written by someone else, or if a newer comment appears before you apply. Comments with mentions, links or images are polished too, but the rewrite is plain text, so add any mention or link back yourself.
- **Fill missing description and acceptance criteria**: a short summary plus up to 5 points, and 4 acceptance criteria. They describe the work only and never name people. Types without an Acceptance Criteria field get it appended to the description. An existing description that names people is rewritten.
- **Polish existing description and acceptance criteria**: the existing text is judged against an ideal standard (a 1-2 line summary, 3 to 5 points, 3 to 5 testable criteria, no names). It is rewritten only when it does not fit, and left alone otherwise. Text with links, images or tables is never rewritten.
- **Add a new progress comment**: one short comment on what is done and what is left.
- **Reset passed Planned End dates**: moves the dates to today through 2 days later, skipping weekends.

Use the filters (type, status, search) and **Select all shown** to choose items. **Stop scan** cancels a running scan.

If the Gemini API fails, use **Use Gemini website instead**: the prompt is copied, Gemini opens in a new tab, and you paste its JSON reply back into the panel.

## Files

- `manifest.json`: extension manifest
- `content.js`: panel and the single-task filler
- `bulk.js`: scan, drafting, filters and Apply
- `background.js`: calls the Gemini API with the key from `.env`
- `test-key.js`: command-line key check
