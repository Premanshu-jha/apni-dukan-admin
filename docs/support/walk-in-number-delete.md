# Deleting a walk-in's number (for support)

For Deepak (support operations) to review. Policy must-do M11.

## When

Someone who visited a salon as a walk-in asks us to delete their mobile number there (they got a WhatsApp message
from the salon on Clozest, or they just don't want the salon to keep it). It is their data: we do it, we don't
argue, and we tell them when it's done.

## Who can do it

Support people and super admins, **from the ticket**. Super admins can also do it from a salon's page. Field agents
can't.

## Steps (from the ticket)

1. Open the ticket. Under **Who asked**, tap **Delete a walk-in's number**.
2. The number they wrote from on WhatsApp is already filled in. If they asked about another number, change it (any
   form is fine: `+91 98480 12345`, `098480 12345`, `9848012345`). Tap **Find salons**.
3. You see every salon that has the number, with what it keeps ("2 walk-in visits · birthday saved").
   - **No salon has it**: nothing to delete. Check the number with them.
   - **One salon**: it is already chosen.
   - **Several**: choose the ones they asked about, or **Choose all**. If they didn't say, ask them; "all" is fine
     when they want the number gone everywhere.
4. Tap **Next**. Check the number and the salons listed. Tap **Yes, delete +91 …**. It can't be undone.
5. Each salon shows its own result:
   - **"Deleted: …"**: done there.
   - **"Nothing left here"**: no visit or birthday had the number any more (an earlier try, or someone else). Any
     loyalty still kept for it there is deleted by this try, so it is done.
   - **"Not sure it went"** or **"Not deleted"**: tap **Try again for the salon(s) that failed**. Doing it twice is
     safe.
6. When the green line says **"Deleted +91 … at …"**, tell them.

Looking up is limited to **30 lookups an hour per person** (each tap on Find salons counts, even for the same
number). If you hit it, the sheet says when to try again. If it
says "a short problem", wait a few seconds and tap **Find salons** again. Only look up a number the person asked
about: each lookup shows where that number has been.

## From a salon's page (super admins)

Businesses → search the salon → open it → **Walk-in's number** → **Delete a walk-in's number** → type the number →
**Next** → **Yes, delete +91 …**. Use this when you already know the salon.

**Loyalty only (rare):** **Find salons** lists a salon only while it has a walk-in visit or a birthday with the
number. If the person says a salon still counts their visits or holds a reward for them but the salon isn't listed,
give the ticket to a super admin with the salon's name: the delete from that salon's page removes the loyalty too.
It then says "… wasn't found at …" (no visit or birthday had the number) and that any loyalty kept there is deleted
now: that is done.

## What goes (at each salon chosen)

- The number on their walk-in visits there. The visits themselves stay, without the number (the salon's own
  day and money records).
- Their yes to WhatsApp messages from that salon.
- Their birthday saved there.
- Come-back reminders, and WhatsApp messages from that salon still waiting to go.
- Their loyalty there: visits counted toward a reward, and rewards not used yet. A reward already used stays in the
  salon's records, without the number.

## What stays

- The records of salons you didn't choose.
- If they replied **STOP** on WhatsApp, that stays: it stops messages from every salon. (A STOP had already deleted
  their birthdays at every salon.)
- If they have a Clozest customer account, it isn't touched. Deleting an account is done by them in the customer app.

## What to tell them (simple words)

"Done. {Salon(s)} on Clozest no longer have your number, and you won't get messages from them. Your loyalty there
(visits counted toward a reward and any reward not used yet) is deleted with it. If you visit again and give your
number, the salon will have it again, and loyalty starts from zero."

## Questions support may get

- *"Will I still get messages?"* Not from that salon. Another salon that has their number can still message them,
  unless they reply STOP, which stops all.
- *"Can the salon add me again?"* Yes, if they give the salon their number again on a later visit.
- *"Did you delete my visits?"* No, only the number on them: the salon's record of the visit stays, without it.
- *"What about my reward?"* A reward not used yet and the visits counted toward one are deleted with the number.
  If they want to use a reward first, do the delete after their visit.

## Not done here

- Nothing about the number is stored on the admin website or written to its logs. On the backend, the team's change
  log (admin_events) keeps who, when, the action (lookup or delete) and the counts (salons found; walk-in rows and
  birthday deleted). It never keeps the number or which salons. (Separately, the security log notes every change
  made on the admin website: who, when, the kind of request and whether it worked; the number travels in the
  request's body, which isn't logged.)
