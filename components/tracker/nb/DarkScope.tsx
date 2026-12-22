/**
 * Dark overlays (add/edit entry, entry detail, confirm delete) still use the
 * old dark styling. Wrapping them here gives them white text and Inter even
 * though the page behind is light. `display: contents` means it adds no box.
 */
export default function DarkScope({ children }: { children: React.ReactNode }) {
  return <div className="nb-darkscope">{children}</div>;
}
