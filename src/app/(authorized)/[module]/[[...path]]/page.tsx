/**
 * A module's page is drawn by the layout beside it. This empty element comes first for Next.js,
 * which scrolls to the page it has just opened: without a box, the scroll goes to what follows it.
 */
export default function ModulePagePlace() {
  return <span hidden />;
}
