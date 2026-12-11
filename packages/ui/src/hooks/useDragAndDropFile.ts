import React from 'react';

export default function useDragAndDropFile() {
  const [isDragging, setIsDragging] = React.useState(false);
  const [files, setFiles] = React.useState<File[] | FileList>([]);

  const handleDragOver = React.useCallback((e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = React.useCallback((e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = React.useCallback(async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setFiles(e.dataTransfer.files);
  }, []);

  const clearFiles = React.useCallback(() => {
    setFiles([]);
  }, []);

  return { handleDragLeave, handleDragOver, handleDrop, isDragging, files, clearFiles };
}
