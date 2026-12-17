import { UploadOutlined } from '@ant-design/icons';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

const extensions = ['.pdf', '.docx', '.txt', '.md'];

interface ResumeFilePickerProps {
  inputRef?: Ref<HTMLInputElement>;
  selected: File | null;
  disabled: boolean;
  onSelect: (file: File | null, error: string | null) => void;
}

export function ResumeFilePicker({ inputRef, selected, disabled, onSelect }: ResumeFilePickerProps) {
  const { t } = useTranslation();
  const chooseFile = (file?: File) => {
    if (disabled || !file) return;
    if (!file.size) return onSelect(null, t('career.resume.emptyFile'));
    if (file.size > 10 * 1024 * 1024 || !extensions.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      return onSelect(null, t('career.resume.invalidFile'));
    }
    onSelect(file, null);
  };

  return (
    <>
      <label className="career-upload-drop" onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          chooseFile(event.dataTransfer.files[0]);
        }}>
        <input ref={inputRef} className="career-visually-hidden" type="file" disabled={disabled}
          accept={extensions.join(',')} aria-label={t('career.resume.chooseFile')}
          onChange={(event) => {
            chooseFile(event.target.files?.[0]);
            event.target.value = '';
          }} />
        <UploadOutlined aria-hidden="true" />
        <span role="status" style={{ overflowWrap: 'anywhere', maxWidth: '100%' }}>
          {selected ? t('career.resume.selectedFile', { name: selected.name }) : t('career.resume.dropHere')}
        </span>
      </label>
      <p className="career-fine">{t('career.resume.uploadHint')}</p>
    </>
  );
}
