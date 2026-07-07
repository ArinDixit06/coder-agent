import React from 'react';
import { GeneratedFileRecord } from '../store/session.store';
import { FileDown, FolderOpen, Presentation, FileSpreadsheet, FileText, File } from 'lucide-react';

interface FileCardProps {
  file: GeneratedFileRecord;
}

export const FileCard: React.FC<FileCardProps> = ({ file }) => {
  const formatBytes = (bytes?: number) => {
    if (bytes === undefined || bytes === null) return 'Unknown size';
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const getFileIcon = (type: string) => {
    switch (type) {
      case 'pptx':
        return <Presentation className="text-[#d24726] shrink-0" size={24} />;
      case 'xlsx':
        return <FileSpreadsheet className="text-[#107c41] shrink-0" size={24} />;
      case 'docx':
        return <FileText className="text-[#2b579a] shrink-0" size={24} />;
      case 'pdf':
        return <FileText className="text-[#f40f0f] shrink-0" size={24} />;
      default:
        return <File className="text-textMuted shrink-0" size={24} />;
    }
  };

  const handleOpen = async () => {
    const result = await window.agentdesk.openFile(file.file_path);
    if (!result.success) {
      alert(`Error opening file: ${result.error || 'Unknown error'}`);
    }
  };

  const handleReveal = async () => {
    const result = await window.agentdesk.revealFile(file.file_path);
    if (!result.success) {
      alert(`Error revealing file: ${result.error || 'Unknown error'}`);
    }
  };

  return (
    <div className="flex items-center gap-3 p-3 bg-panel border border-borderDark/60 rounded-xl hover:border-accent/40 hover:bg-panel/80 transition-all duration-200 group">
      {/* Icon */}
      <div className="p-2 bg-background border border-borderDark/40 rounded-lg group-hover:border-accent/10 transition-colors">
        {getFileIcon(file.file_type)}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <h4 className="text-[13px] font-mono font-medium text-textMain truncate select-all" title={file.file_name}>
          {file.file_name}
        </h4>
        <span className="text-[11px] text-textMuted font-mono">
          {file.file_type.toUpperCase()} • {formatBytes(file.size_bytes)}
        </span>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1.5 opacity-80 group-hover:opacity-100 transition-opacity">
        <button
          onClick={handleOpen}
          title="Open file"
          className="p-1.5 bg-background border border-borderDark/60 rounded-lg text-textMuted hover:text-accent hover:border-accent/30 transition-all cursor-pointer"
        >
          <FolderOpen size={14} />
        </button>
        <button
          onClick={handleReveal}
          title="Reveal in File Explorer"
          className="p-1.5 bg-background border border-borderDark/60 rounded-lg text-textMuted hover:text-accent hover:border-accent/30 transition-all cursor-pointer"
        >
          <FileDown size={14} />
        </button>
      </div>
    </div>
  );
};
