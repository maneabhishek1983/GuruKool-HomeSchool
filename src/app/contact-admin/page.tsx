import { redirect } from 'next/navigation';

/**
 * The old "Contact administrator" form sent nothing and logged what people
 * typed. Contact is by email now, on /contact.
 */
export default function ContactAdminPage() {
  redirect('/contact');
}
