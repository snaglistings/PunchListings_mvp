import { notFound } from 'next/navigation';
import CalendarHarness from './calendar-harness';

export default function React19TestPage() {
  if (process.env.ENABLE_REACT19_TEST_HARNESS !== 'true') notFound();
  return <CalendarHarness />;
}
