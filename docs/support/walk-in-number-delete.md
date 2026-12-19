# Deleting a walk-in's number or someone's account; Pro call-backs and a salon's plan (for support)

For Deepak (support operations) to review. Policy must-dos M11 (a walk-in's number) and M13 (a whole account, at the
end).

## When

Someone who visited a salon as a walk-in asks us to delete their mobile number there (they got a WhatsApp message
from the salon on Clozest, or they just don't want the salon to keep it). It is their data: we do it, we don't
argue, and we tell them when it's done.

## Who can do it

Support people and super admins, **from the ticket**. Super admins can also do it from a salon's page. Field agents
can't.

## Steps (from the ticket)

The sheet (and More, and Call-backs waiting) also says whether **WhatsApp reminders 1 hour before** are **live** or
**not live yet**. That is only the reminder an hour before a walk-in's visit: while not live, no walk-in gets one from
Clozest. Birthday wishes and come-back messages start separately, when their messages are set up, so "live" doesn't
mean those go yet.

1. Open the ticket. Under **Who asked**, tap **Delete a walk-in's number**.
2. The number they wrote from on WhatsApp is already filled in. If they asked about another number, change it (any
   form is fine: `+91 98480 12345`, `098480 12345`, `9848012345`). Tap **Find salons**.
   Only the person's own number. If they're not writing from WhatsApp, don't read out the salons; ask them to
   WhatsApp from that number.
3. You see every salon that has the number, with what it keeps ("2 walk-in visits · birthday saved", or
   "… · loyalty" when the salon also counts their visits toward a reward).
   - **Loyalty only**: no visit or birthday has the number there any more, but the salon still keeps it for loyalty
     (visits counted toward a reward, rewards not used yet). The sheet says so under it. Delete it there like any
     other: that takes the loyalty, and its line then says "Deleted: their loyalty here".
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

**Loyalty only:** a salon that keeps the number only for loyalty is listed by **Find salons** too ("Loyalty only"),
so you can delete it from the ticket. (Before backend #120 it wasn't listed and needed a super admin's delete from
the salon page; that still works.)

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
- If they have a Clozest account, it isn't touched. If they want their whole account deleted, see "Deleting someone's
  account" below.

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

## Deleting someone's account (M13)

For someone who asks us to delete their **whole Clozest account** without the app (they can't open it, lost the
phone, or just ask us). Google Play requires that people can ask for this outside the app. A customer, a helper, a
barber or a shop owner. It is the same deletion as **Delete account** in the app.

**Who:** support people (on tickets given to them) and super admins, from the ticket. Field agents can't.

**Only for a request we can trust:** it came from the app, from WhatsApp, or from an email we could prove was
theirs. (From round 2026-12 only the app makes tickets by itself.) If not, the sheet tells you to ask them to **write in the
app (Chat with us)**, and delete it from that ticket; if they can't sign in, make a ticket by hand with their number. **A ticket you made by hand** (from an email you copied
in) needs one more step first: a code by SMS to their account's phone, read back to you (below). Your tick that you
confirmed their number is not enough.

### Steps

1. Open the ticket. Under **Who asked**, tap **Delete their account**. Nothing is deleted yet.
   - **A ticket made by hand starts with "First, a code to their phone".** Tap **Send code**. Tell them: *"We've
     sent a code to the number ending 45."* (The sheet shows the last two digits; it never shows the number.)
     **Then, before asking for the code, always say:** *"This code is to DELETE your Clozest account. Only read it
     to me if you asked us to delete it."* The SMS comes on Clozest's own support-code template, not the sign-in
     code's; still say this yourself, so they hear what the code is for. If they hesitate or say they didn't ask, stop: don't take the code.
     Then ask them to read it out. Type the 6 digits and tap **Check the code**. When it says **"Code checked: 30 minutes left
     to check and delete"**, go on below. If the 30 minutes run out, the sheet asks for a new code.
2. Tap **Check who it is**. You see the name, and either "A customer's account" or "Owner of #1042 {salon}" with
   the salon's status. Under **If you delete it** it says exactly what happens.
3. **Confirm with them that this is their account.** Want to tell them anything? Reply on the ticket now: after the
   delete a reply may not reach them.
4. Tap **Next**. Read the list once more, tick **"They asked on this ticket to delete their account, and I've told
   them what happens"**, then tap **Yes, delete {name}'s account**. It can't be undone.
5. The green box says what was done. Tell them it's done (if a reply can't reach them any more, the ticket says so),
   then close the ticket.

### What happens

- **A customer** (also a helper or barber): the account is deleted like **Delete account** in the app: signed out on
  every phone and their details wiped. A helper or barber is taken off their salon.
- **A shop owner**: the shop is **closed first**: it leaves the app, bookings ahead are cancelled, and everyone
  working there is taken off it. Its **AutoPay is stopped at Razorpay** (nothing more is charged) and a **Google Play
  subscription stops renewing**. **Days already paid for are not refunded.** Then the account is deleted.
  If the result says **"AutoPay stop pending"** or **"Google Play stop pending"**, Razorpay (or Google) hasn't confirmed it yet. You don't need
  to do anything: it is tried again automatically until they confirm. If they write later that they were charged,
  give the ticket to a super admin.
- The ticket's History says "Account deleted on their request" (and, for a ticket made by hand, that a code was sent
  and read back). The super admins get an email about every deletion by support. The team's change log keeps who did it, when, the
  ticket, the account and the shop, never a phone or an email.

### When it refuses (it says so in the sheet)

| What the sheet says | What to do |
|---|---|
| "We can't be sure this request came from the account's owner" | Ask them to write in the app (Chat with us) and delete from that ticket. They can't sign in: make a ticket by hand with the account's number and send a code. |
| "This ticket doesn't lead to a Clozest account" | No account has its number or email (or it is deleted already). Ask which number they sign in with, and make a ticket by hand with it. |
| "This account is on our team" | A super admin takes them off the team (Team page) first. |
| "Not deleted: the app refuses for now. It says: …" | The app's own reason, as the app would tell them (e.g. a booking starting within the hour). Tell them, and delete once it is sorted. |
| "This ticket now leads to a different account" | Tap **Check again**, and confirm the new name with them before deleting. |
| "This ticket isn't yours any more" | It was given to someone else. Nothing was deleted. |
| "30 accounts in the last hour" | The most per person in an hour (checks count too). Try again when it says. |
| "A short problem" / "Not sure it went" | Tap again: it is safe. An account is never deleted twice; a second try says "already deleted". |
| "This ticket was made by hand, so first send a code…" | The code's 30 minutes ran out (or it was never sent). Send a new code and type in what they read out. |
| "That code is not right… 3 tries left" | Ask them to read it again, slowly. |
| "Too many wrong codes" / "This code has run out" | Tap **Send a new code** (codes last 10 minutes and work once; 5 wrong tries end a code). |
| "Too many codes were sent to this number just now" | At most 3 codes to a phone in 10 minutes. Wait the minutes it says. |
| "We can't send codes right now" | Today's SMS limit was reached. Try later, or ask them to write in the app (Chat with us). |
| "The code SMS isn't set up yet, so a ticket made by hand can't be deleted" | The support-code SMS isn't set up on the server yet (`SUPPORT_CODE_SMS_OFF`): no code was made or sent. Ask them to write "Delete my Clozest account" in the app (Chat with us), and delete it on that ticket. |
| "…a different account than the one the code went to" | The ticket was linked to someone else meanwhile. Send a new code and confirm the name with them. |

### Questions support may get

- *"Will my money come back?"* No: days already paid for are not refunded. Nothing more is charged.
- *"Can I come back?"* Yes, by signing up again with their number. It is a new account: nothing from the old one.
- *"My salon's customers had bookings."* Bookings ahead are cancelled when the salon closes, the same as when an
  owner closes it in the partner app (it runs in the background, so it can take a few minutes).
- *"I only want my salon closed, not my account."* Don't delete the account: the owner closes the salon in the
  partner app, or ask a super admin.

## Pro call-backs and a salon's plan

**Call-backs waiting** (Tickets → **Call-backs waiting ›**): Pro salon owners who tapped "Call me back", the one due
first at the top (due by 10 am the morning after they asked).

1. Call them on the **sign-in number** shown.
2. They answered and it's sorted: tap **Called them**. It leaves the list.
3. Nobody picked up: tap **No answer**. It stays in the list with **"Tried 2 times, last 4:10 PM"**; try again later.
   If they ask for a call-back again, the count starts from 0.

The same two buttons are on the ticket itself.

**Their salon's plan** (on the ticket, under **Who asked**, when the person works in a salon): one plain line, for
example "Pro · ₹1,999 a month · AutoPay on (UPI, Razorpay) · changing to Start from 12 Jan 2027 · paid until 12 Jan 2027
· last payment 12 Dec 2026, paid",
and whether they are its owner, a helper or a barber. Use it to answer "am I paid up?", "is my AutoPay on?" and "did
my payment go through?". How AutoPay is paid tells them where to stop it themselves: a card in their bank's app, UPI in
their UPI app, Google Play in the Play Store. It is read only: you can't change a plan or a payment from it. "AutoPay stop pending" means
Razorpay or Google Play hasn't confirmed the stop yet (it is tried again by itself). "(a test payment)" is a test,
not real money. Anything else about money (a refund, a double charge): give the ticket to a super admin.
