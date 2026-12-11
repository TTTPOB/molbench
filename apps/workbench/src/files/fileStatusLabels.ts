import { t } from '@molbench/i18n';

interface ReceiptFormattingInput {
  notice?: string;
  downloadNotice?: string;
  time?: Date | null;
  previous?: ReceiptFormattingInput | null;
  fileName?: string | null;
  messages?: readonly unknown[];
}

// A download notice replaces the message list; otherwise the original list passes through.
type FormattedReceipt<Receipt extends ReceiptFormattingInput> = (
  Omit<Receipt, 'notice' | 'downloadNotice' | 'time' | 'previous'>
  | Omit<Receipt, 'notice' | 'downloadNotice' | 'time' | 'previous' | 'messages'>
) & {
    time: ReceiptFormattingInput['time'];
    message: string;
    messages?: readonly unknown[];
  };

/** Session-only receipts are translated at render/read time, never stored in the project. */
export function fileStatusForDisplay<Receipt extends ReceiptFormattingInput>({ notice, downloadNotice, time, previous, ...status }: Receipt, kind?: 'molecule' | 'project'): FormattedReceipt<Receipt> {
  return { ...status, ...(downloadNotice ? { messages: [...(status.messages || []), t(`collab:fileStatus.${downloadNotice}`)] } : {}), time, message: t(`collab:fileStatus.${notice}`, {
    name: status.fileName || t(kind === 'molecule' ? 'collab:workbenchShell.unnamedMoleculeDocument' : 'collab:workbenchShell.unnamedCloningProject'), time: time?.toLocaleTimeString(),
    previous: previous ? fileStatusForDisplay(previous, kind).message : undefined,
  }) };
}
