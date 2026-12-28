import { FIRST_ANSWER } from '../tickets/tellMe'

/**
 * How to do three jobs, step by step and with what to say: on the signed-in "Your day" only (Nikhil's N12), never on the
 * public page procedure.html. "**…**" is bold; one line is one paragraph.
 */
export interface Job {
  id: string
  title: string
  /** Only super admins can do it */
  superAdmin?: boolean
  lines: string[]
}

export const JOBS: Job[] = [
  {
    id: 'job-calls',
    title: 'A booking that reached no salon phone',
    lines: [
      '**What to do:** it is at the very top of your start page. The soonest salon is open; tap another line to open it. Call the number customers see, then the owner\'s. Then tap "Called", only after you have spoken to somebody of the salon.',
      '**To the salon:** "Hello, this is Clozest. You have a booking today at 6:05: Asha comes for a haircut with Ravi. Your phone didn\'t get our message. Can you take it? Please open the app now, look at today, and switch booking alerts on. I\'ll wait."',
      '**The salon can\'t take it:** "Please cancel it in the app now, so the customer is told and nothing counts against them."',
      '**Nobody picks up?** Try the other number, and again in 10 minutes. Never tap "Called" for that. It rings again an hour before the visit.',
      '**Still nobody, 45 minutes before the visit at the latest:** tap "Nobody answers" under the booking. It shows the customer\'s number, from 3 hours before the visit. Each look is logged, and there is a limit an hour and a day. Don\'t write the number down.',
      '**To the customer:** "Hello, this is Clozest. We can\'t reach the salon for your booking at 6:05, so please don\'t go. Please cancel it in the app now, while we talk: then it doesn\'t count against you. You can book another time or salon."',
      'It is true if they cancel before the salon sees the booking. Did they get a strike all the same? Take it off under Strikes.',
      '**On the way already:** "If it is closed, tap \'I can\'t find the salon\'. I\'m still calling them."',
      '**"It is our side":** many salons are hit at once. A super admin opens Claude and says: "Booking alerts reach no salon, look at Railway and Firebase." Keep calling meanwhile.',
      '**How fast:** as soon as you see it, and an hour before the visit at the latest, on Sundays too. It rings from 8 AM to 10 PM. At night it waits until 8, or until an hour before the visit. A visit less than 2 hours away always rings by itself.',
    ],
  },
  {
    id: 'job-free-days',
    title: '30 more free days',
    superAdmin: true,
    lines: [
      '**What to do:** open the salon\'s page and read how many people came to it through Clozest, and what became of its bookings. Bookings that were never started? Call and ask first. Then tap "Give 30 more free days" and write why. When Clozest has brought new customers, it asks for a second reason. It is given once and can\'t be taken back.',
      '**The day matters:** once the trial is over, the 30 days start at your tap. Give them on the day customers can book the salon, not before. Then call the owner.',
      '**AutoPay is on:** the page lists the steps. Is the trial over? "Check payment again" comes before you stop anything.',
      '**It says something else:** nothing was given. Do what the line says; what you wrote stays.',
      '**Razorpay doesn\'t know the AutoPay:** search for it in Razorpay\'s dashboard, in live mode, before you tick. Does it come up for a second salon? Stop and don\'t tick: our Razorpay keys are probably wrong. Open Claude and say: "Razorpay doesn\'t know AutoPay sub_…, check our Razorpay keys."',
      '**Someone paid all the same:** give it back the same working day. It is on Payments, By hand, with the steps. Refund the full amount; at Google WITHOUT revoke, or the salon\'s plan stops. Tell the owner. Refund first, then tap "Done".',
      '**How fast:** before the trial ends. Mondays, look at the trials that end soon. Answer an owner who asks the same working day.',
    ],
  },
  {
    id: 'job-tell-me',
    title: 'Tell me when one opens',
    lines: [
      '**What to do:** on Tickets, tap "Tell me when one opens". Answer those that say "Wants our answer". "No salon yet" needs nothing.',
      `**First answer, always the same:** "${FIRST_ANSWER}" Its text to copy is on that page and on the ticket. Send it with "Send reply".`,
      '**A salon opened:** approved isn\'t enough. Find it in the customer app and go as far as Confirm. A super admin sees on its page who asked within 5 km ("Asked near here"), with the text to copy. Write to each with "Send & resolve".',
      '**Remember:** the place is erased once they are told, so look at the map before. "Send reply" leaves them on the list. Never write their address in an answer.',
      '**How fast:** first answers on Mondays and Thursdays, always within 7 days. The news within 2 days.',
    ],
  },
]
