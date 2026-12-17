# Deleting a walk-in's number (for support)

For Deepak (support operations) to review. Policy must-do M11.

## When

Someone who visited a salon as a walk-in asks us to delete their mobile number there (they got a WhatsApp message
from the salon on Clozest, or they just don't want the salon to keep it). It is their data: we do it, we don't
argue, and we tell them when it's done.

## Who can do it today

A **super admin**, on the salon's page in the admin website. A support person (designation Support) can't open a
salon's page yet, so: **give the ticket to a super admin** (Give to someone else) with a note naming the salon and
the number. Field agents can't do it.

## Before you start, find out

1. **The number** they want deleted. Usually the number they wrote from. Any form is fine: `+91 98480 12345`,
   `098480 12345`, `9848012345`.
2. **Which salon.** The WhatsApp message they got names the salon. Otherwise ask for its name and area. If it was
   more than one salon, do it once per salon.

## Steps (super admin)

1. Businesses → search the salon → open it.
2. Scroll to **Walk-in's number** → **Delete a walk-in's number**.
3. Type or paste the number. Read what goes (below). Tap **Next**.
4. Check the number and the salon in the question "Delete +91 …?". Tap **Yes, delete +91 …**. It can't be undone.
5. Read the result:
   - **"Deleted +91 … at …"**: done. Tell them.
   - **"… wasn't found at …"**: nothing had that number at this salon. Check the number and the salon with them.
   - **"Nothing left for … "** after a network problem: the first try most likely did it. Tell them it's done.
   - **Offline**: we can't tell whether it went through. Tap **Yes, delete** again when online: doing it twice is safe.

## What goes (at that salon only)

- The number on their walk-in visits there. The visits themselves stay, without the number (the salon's own
  day and money records).
- Their yes to WhatsApp messages from that salon.
- Their birthday saved there.
- Come-back reminders, and WhatsApp messages from that salon still waiting to go.

## What stays

- Other salons' records of the number (do each salon they name).
- If they replied **STOP** on WhatsApp, that stays: it stops messages from every salon.
- If they have a Clozest customer account, it isn't touched. Deleting an account is done by them in the customer app.

## What to tell them (simple words)

"Done. {Salon} on Clozest no longer has your number, and you won't get messages from them about it. If another salon
also has your number, tell us which one."

## Questions support may get

- *"Will I still get messages?"* Not from that salon. Another salon that has their number can still message them,
  unless they reply STOP, which stops all.
- *"Can the salon add me again?"* Yes, if they give the salon their number again on a later visit.
- *"Did you delete my visits?"* No, only the number on them: the salon's record of the visit stays, without it.

## Not done here

- Nothing about the number is stored on the admin website or written to its logs. The backend's admin log records
  only that a delete was made (who, when, the address and the answer), not the number.
