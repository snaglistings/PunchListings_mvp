'use client';

import { useState } from 'react';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';

export default function CalendarHarness() {
  const [date, setDate] = useState();
  const [submittedDate, setSubmittedDate] = useState('');
  const [error, setError] = useState('');

  const submit = (event) => {
    event.preventDefault();
    if (!date) {
      setError('Choose a date before submitting.');
      return;
    }
    setError('');
    setSubmittedDate(date.toISOString().slice(0, 10));
  };

  return (
    <main className="mx-auto max-w-md space-y-4 p-8">
      <h1 className="text-xl font-semibold">Calendar form test</h1>
      <form onSubmit={submit} noValidate>
        <Calendar
          mode="single"
          selected={date}
          onSelect={(nextDate) => {
            setDate(nextDate);
            setError('');
          }}
          defaultMonth={new Date(2030, 4, 1)}
          data-testid="calendar-picker"
        />
        <Button type="submit">Submit selected date</Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {submittedDate && <output data-testid="submitted-date">{submittedDate}</output>}
    </main>
  );
}
