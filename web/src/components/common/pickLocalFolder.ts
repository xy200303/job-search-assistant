export interface PickedLocalFolder {
  folderName: string;
  displayPath: string;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<{ name: string }>;
}

/**
 * Opens the OS native directory chooser in Chromium browsers via File System Access API
 * (`window.showDirectoryPicker`), falling back to `<input webkitdirectory>` in other browsers.
 */
export async function pickBrowserLocalFolder(): Promise<PickedLocalFolder | null> {
  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const handle = await win.showDirectoryPicker({ mode: 'read' });
      return {
        folderName: handle.name,
        displayPath: handle.name,
      };
    } catch {
      return null;
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.setAttribute('webkitdirectory', '');
    input.style.display = 'none';
    document.body.appendChild(input);

    input.addEventListener('change', () => {
      const first = input.files?.[0];
      document.body.removeChild(input);
      if (!first) {
        resolve(null);
        return;
      }
      const rel = first.webkitRelativePath || first.name;
      const folderName = rel.split('/')[0] || first.name;
      resolve({ folderName, displayPath: folderName });
    });

    input.addEventListener('cancel', () => {
      document.body.removeChild(input);
      resolve(null);
    });

    input.click();
  });
}
