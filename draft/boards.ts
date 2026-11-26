// The boards of the pinned canvas (design/canvas/v1, README table and canvas.json), grouped for the draft index.
// `w` is the board's $preview width: 390 marks a phone board.
export interface Board {
  file: string;
  title: string;
  w: number;
}

export const GROUPS: { name: string; boards: Board[] }[] = [
  { name: "Dashboard", boards: [{ file: "Artboard-brj7", title: "Dashboard (Owner)", w: 1440 }] },
  {
    name: "Pipeline",
    boards: [
      { file: "Pipeline", title: "Pipeline", w: 1440 },
      { file: "Survey2-Project", title: "Project overview", w: 1440 },
      { file: "Survey2-Quote", title: "Quote", w: 1440 },
      { file: "Survey2-Crew", title: "Crew phone", w: 390 },
    ],
  },
  {
    name: "Project tabs",
    boards: [
      { file: "Project-Lead", title: "Project, Lead tab", w: 1440 },
      { file: "Project-Measure", title: "Project, Measure tab", w: 1440 },
      { file: "Project-Agreement", title: "Project, Agreement tab", w: 1440 },
      { file: "Project-Materials", title: "Project, Materials tab", w: 1440 },
      { file: "Project-Production", title: "Project, Production tab", w: 1440 },
      { file: "Project-Payments", title: "Project, Payments tab", w: 1440 },
      { file: "Project-Closeout", title: "Project, Closeout tab", w: 1440 },
    ],
  },
  {
    name: "Customer",
    boards: [
      { file: "Document", title: "Customer document", w: 1440 },
      { file: "Customer-Link", title: "Customer link page", w: 390 },
      { file: "CustomerDrawer", title: "Customer panel on any page", w: 1440 },
    ],
  },
  {
    name: "Maps and canvass",
    boards: [
      { file: "Maps", title: "Maps", w: 1440 },
      { file: "Canvass", title: "Canvass", w: 1440 },
      { file: "Canvass-Phone", title: "Canvass phone", w: 390 },
      { file: "Field-Sales", title: "Sales phone", w: 390 },
    ],
  },
  { name: "Pricebook", boards: [{ file: "Pricebook", title: "Pricebook", w: 1440 }] },
  { name: "Tools", boards: [{ file: "Tools", title: "Tools", w: 1440 }] },
  {
    name: "Team Hub",
    boards: [
      { file: "TeamHub", title: "Team Hub", w: 1440 },
      { file: "TeamHub-Customers", title: "Team Hub, Customers tab", w: 1440 },
      { file: "TeamHub-People", title: "Team Hub, People tab", w: 1440 },
    ],
  },
  {
    name: "Index",
    boards: [
      { file: "Index", title: "Index", w: 1440 },
      { file: "Reports", title: "Reports and exports", w: 1440 },
      { file: "Settings", title: "Settings", w: 1440 },
      { file: "SignIn", title: "Sign in", w: 390 },
    ],
  },
  { name: "Shell template", boards: [{ file: "_Shell", title: "Shell template", w: 1440 }] },
];

export const BOARDS: Board[] = GROUPS.flatMap((g) => g.boards);
