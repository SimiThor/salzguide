import { guardAdminPage } from "@/lib/admin-guard";
import EventForm from "@/components/admin/EventForm";
import BackButton from "@/components/BackButton";

export default async function NewEventPage() {
  await guardAdminPage();
  return (
    <div className="space-y-4">
      <BackButton fallbackHref="/admin/events" />
      <EventForm isNew />
    </div>
  );
}
