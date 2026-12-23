import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'react-hot-toast';
import { FileDropzone } from '../FileDropzone';

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn() } }));

const renderDropzone = (handleFileChange = jest.fn()) => {
  render(
    <FileDropzone
      handleClick={jest.fn()}
      hiddenFileInput={React.createRef()}
      errors={{ client: [], server: [] }}
      handleFileChange={handleFileChange}
      setProgress={jest.fn()}
      progress={0}
    />
  );
  return handleFileChange;
};

const drop = (file: File) =>
  fireEvent.drop(document.querySelector('[data-cy="bulk-upload-dropzone"]') as Element, {
    dataTransfer: { files: [file], types: ['Files'] },
  });

describe('FileDropzone', () => {
  beforeEach(() => jest.clearAllMocks());

  test('should show the size limit the page validates against', () => {
    renderDropzone();
    expect(screen.getByText('Max: 5 MB')).toBeInTheDocument();
  });

  test('should refuse a dropped file that is not a CSV', async () => {
    const handleFileChange = renderDropzone();
    drop(new File(['a'], 'bad.txt', { type: 'text/plain' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Please upload a CSV file'));
    expect(handleFileChange).not.toHaveBeenCalled();
  });

  test('should take a dropped CSV', async () => {
    const handleFileChange = renderDropzone();
    drop(new File(['id\n1'], 'rows.csv', { type: 'text/csv' }));
    await waitFor(() => expect(handleFileChange).toHaveBeenCalledTimes(1));
  });
});
