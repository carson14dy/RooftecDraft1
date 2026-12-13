// The Notifications pane's words for each notice kind (A50a, moved to the shell in A50b). GET /api/notifications/choices answers with the kind's key only, so the page
// words every kind from this map: one line for each kind in server/notifications.ts's NOTICE_KINDS (tests/unit/shell-notice-labels.test.ts
// holds the two lists together, and the word files hold each line). Pure data: no import, no request.
export const NOTICE_LABELS: Readonly<Record<string, string>> = {
  quote_waiting_approval: "Quote versions waiting for approval",
  change_order_waiting: "Change orders waiting on the Owner",
  quote_decision: "The Owner’s approvals and returns on your quotes",
  change_order_decision: "Approvals and returns on your change orders",
  support_message: "Messages to support",
  material_delivery: "Deliveries and delivery check-ins",
  payment_recorded: "Payments recorded on a job",
  invoice_issued: "Invoices issued on a job",
  booking_request: "New booking requests",
  booking_decided: "Booking requests accepted or declined",
  backup: "Backups that failed or are late",
  disk_space: "The backup disk is getting full",
  storm_day: "Storm days near watched addresses",
  work_order_published: "Work orders published on your jobs",
  readiness_signed: "Readiness signed on a job",
  workday_proposed: "Work days proposed on a job",
  change_request_submitted: "Change requests submitted on a job",
  change_request_returned: "Change requests returned to you",
  change_request_priced: "Change requests priced",
};
