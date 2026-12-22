import { redirect } from "next/navigation";

// Deal pages moved into the OS workspace.
export default function DealRedirect({ params }) {
  redirect(`/os/deals/${encodeURIComponent(params.id)}`);
}
