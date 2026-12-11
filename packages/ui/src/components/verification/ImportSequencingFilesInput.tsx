import React from 'react';
import { sequencingFileExtensions } from '@molbench/utils/sequencingFileExtensions';
import LocalFilePicker from '../LocalFilePicker.tsx';
import type { LocalFilePickerProps } from '../LocalFilePicker';

type Props = Pick<LocalFilePickerProps, 'label' | 'disabled'> & { onFileChange: LocalFilePickerProps['onFiles'] };

export default function ImportSequencingFilesInput({ onFileChange, label, disabled }: Props) {
  return <LocalFilePicker label={label} accept={sequencingFileExtensions.map(ext => '.' + ext).join(',')}
    multiple onFiles={onFileChange} disabled={disabled} variant="contained" />;
}
