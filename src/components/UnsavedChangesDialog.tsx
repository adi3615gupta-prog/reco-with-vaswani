import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { resolveUnsavedPrompt, subscribeUnsavedPrompt } from '@/lib/unsavedChanges';

/**
 * Asks before leaving a screen with unsaved work. Mounted once in App.
 * Stay is first in the footer so it gets focus; Escape also means Stay.
 */
export default function UnsavedChangesDialog() {
  const [labels, setLabels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeUnsavedPrompt(setLabels), []);

  const choose = async (choice: 'save' | 'discard' | 'stay') => {
    setBusy(true);
    try {
      await resolveUnsavedPrompt(choice);
    } finally {
      setBusy(false);
    }
  };

  const open = labels.length > 0;

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next && !busy) void choose('stay'); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unsaved changes</AlertDialogTitle>
          <AlertDialogDescription>
            Save your changes before you leave this screen?
            <ul className="mt-2 list-disc pl-5 text-foreground">
              {labels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => choose('stay')}>
            Stay
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => choose('discard')}>
            Don&apos;t save
          </Button>
          <Button disabled={busy} onClick={() => choose('save')}>
            Save and switch
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
