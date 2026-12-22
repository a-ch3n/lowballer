import { redirect } from "next/navigation";

// The Deal Board moved into the OS workspace.
export default function Board() {
  redirect("/os/deals");
}
