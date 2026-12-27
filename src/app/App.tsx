import { Link, Route, Routes } from 'react-router'
import { EmptyState, Page } from '../components/ui'
import { AdminCodeStep } from '../features/auth/AdminCodeStep'
import { CodeStep } from '../features/auth/CodeStep'
import { EmailStep } from '../features/auth/EmailStep'
import { NameStep } from '../features/auth/NameStep'
import { PhoneStep } from '../features/auth/PhoneStep'
import { RecoverStep } from '../features/auth/RecoverStep'
import { YourDay } from '../features/day/YourDay'
import { More } from '../features/more/More'
import { Leads } from '../features/leads/Leads'
import { Dashboard } from '../features/shops/Dashboard'
import { ShopDetail } from '../features/shops/ShopDetail'
import { ShopList } from '../features/shops/ShopList'
import { Support } from '../features/support/Support'
import { AddMember, EditMember } from '../features/team/MemberForm'
import { Team } from '../features/team/Team'
import { TestMode } from '../features/testmode/TestMode'
import { Analytics } from '../features/analytics/Analytics'
import { AppReleases } from '../features/releases/AppReleases'
import { TicketDetail } from '../features/tickets/TicketDetail'
import { TicketList } from '../features/tickets/TicketList'
import { CallbacksWaiting } from '../features/tickets/CallbacksWaiting'
import { TellMe } from '../features/tickets/TellMe'
import { OneSalonCards, SalonCards } from '../features/cards/SalonCards'
import { SalonChecks } from '../features/checks/SalonChecks'
import { SalonChecksSalon } from '../features/checks/SalonPage'
import { PlanRefunds } from '../features/shops/PlanRefunds'
import { ByHand } from '../features/shops/ByHand'
import { NewFromEmail } from '../features/tickets/NewFromEmail'
import { Catalogue } from '../features/kirana/Catalogue'
import { FailedRefunds } from '../features/kirana/FailedRefunds'
import { Fssai } from '../features/kirana/Fssai'
import { Gs1 } from '../features/kirana/Gs1'
import { Import } from '../features/kirana/Import'
import { Kirana } from '../features/kirana/Kirana'
import { OpenOrders } from '../features/kirana/OpenOrders'
import { Payouts } from '../features/kirana/Payouts'
import { Reviews } from '../features/kirana/Reviews'
import { ScanStats } from '../features/kirana/ScanStats'
import { UpiChecks } from '../features/kirana/UpiChecks'
import { WhatsAppHolds } from '../features/more/WhatsAppHolds'
import { AdminGate, FieldTeamOnly, FinishingProfile, KiranaOnly, SignedIn, SignedOutOnly, SuperAdminOnly, TicketsOnly } from './guards'
import { Bare, Shell } from './Shell'

export function App() {
  return (
    <Routes>
      <Route element={<Bare />}>
        <Route element={<SignedOutOnly />}>
          <Route path="/signin" element={<PhoneStep />} />
          <Route path="/signin/code" element={<CodeStep />} />
          <Route path="/signin/recover" element={<RecoverStep />} />
        </Route>
        <Route element={<FinishingProfile />}>
          <Route path="/welcome/email" element={<EmailStep />} />
          <Route path="/welcome/admin-code" element={<AdminCodeStep />} />
          <Route path="/welcome/name" element={<NameStep />} />
        </Route>
      </Route>

      <Route element={<SignedIn />}>
        <Route element={<AdminGate />}>
          <Route element={<Shell />}>
            <Route element={<FieldTeamOnly />}>
              <Route index element={<Dashboard />} />
              <Route path="/shops" element={<ShopList />} />
              <Route path="/shops/:id" element={<ShopDetail />} />
              <Route path="/leads" element={<Leads />} />
            </Route>
            <Route element={<TicketsOnly />}>
              <Route path="/tickets" element={<TicketList />} />
              <Route path="/your-day" element={<YourDay />} />
              <Route path="/tickets/new-from-email" element={<NewFromEmail />} />
              <Route path="/tickets/callbacks" element={<CallbacksWaiting />} />
              <Route path="/tickets/tell-me" element={<TellMe />} />
              <Route path="/tickets/:id" element={<TicketDetail />} />
              <Route path="/salon-checks" element={<SalonChecks />} />
              <Route path="/salon-checks/:tab" element={<SalonChecks />} />
              <Route path="/salon-checks/salon/:shopId" element={<SalonChecksSalon />} />
              <Route path="/salon-cards" element={<SalonCards />} />
              <Route path="/salon-cards/checks" element={<SalonCards which="decide" />} />
              <Route path="/salon-cards/taken-off" element={<SalonCards which="off" />} />
              <Route path="/salon-cards/salon/:shopId" element={<OneSalonCards />} />
              <Route path="/salon-cards/code/:code" element={<OneSalonCards />} />
            </Route>
            <Route path="/more" element={<More />} />
            <Route element={<SuperAdminOnly />}>
              <Route path="/support" element={<Support />} />
              <Route path="/team" element={<Team />} />
              <Route path="/team/new" element={<AddMember />} />
              <Route path="/team/:id" element={<EditMember />} />
              <Route path="/test-mode" element={<TestMode />} />
              <Route path="/app-releases" element={<AppReleases />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/payments/refunds" element={<PlanRefunds />} />
              <Route path="/payments/by-hand" element={<ByHand />} />
              <Route path="/whatsapp/holds" element={<WhatsAppHolds />} />
            </Route>
            {/* Kirana (VITE_KIRANA_ENABLED): each address only for the roles the backend allows (features/kirana/menu.ts) */}
            <Route element={<KiranaOnly />}>
              <Route path="/kirana" element={<Kirana />} />
              <Route path="/kirana/orders" element={<OpenOrders />} />
              <Route path="/kirana/upi" element={<UpiChecks />} />
              <Route path="/kirana/fssai" element={<Fssai />} />
              <Route path="/kirana/reviews" element={<Reviews />} />
              <Route path="/kirana/catalogue" element={<Catalogue />} />
              <Route path="/kirana/import" element={<Import />} />
              <Route path="/kirana/gs1" element={<Gs1 />} />
              <Route path="/kirana/scans" element={<ScanStats />} />
              <Route path="/kirana/refunds" element={<FailedRefunds />} />
              <Route path="/kirana/payouts" element={<Payouts />} />
            </Route>
            <Route
              path="*"
              element={
                <Page back="/">
                  <EmptyState
                    title="Page not found"
                    action={
                      <Link to="/" className="text-link underline">
                        Go to the dashboard
                      </Link>
                    }
                  />
                </Page>
              }
            />
          </Route>
        </Route>
      </Route>
    </Routes>
  )
}
