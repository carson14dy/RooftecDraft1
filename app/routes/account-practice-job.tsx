import { SampleJobPage } from "../pages/account/SampleJobPage";

export function meta() {
  return [{ title: "Sample job · Rooftec" }];
}

/** The sample job: whether it is there, Add and Remove (Sample 2). Owner/Admin only: anyone else is sent to /. */
export default function AccountSampleJobRoute() {
  return <SampleJobPage />;
}
