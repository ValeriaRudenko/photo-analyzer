import { motion } from 'framer-motion';
import { Folder } from 'lucide-react';
import type { Folder as FolderType } from '../types';

interface FolderSidebarProps {
  folders: FolderType[];
  activeFolder?: string;
  onSelect: (folder?: string) => void;
}

const FolderSidebar = ({ folders, activeFolder, onSelect }: FolderSidebarProps) => (
  <motion.aside
    initial={{ opacity: 0, x: -20 }}
    animate={{ opacity: 1, x: 0 }}
    className="hidden w-64 flex-shrink-0 flex-col gap-3 rounded-2xl border border-white/10 bg-card/80 p-6 shadow-xl backdrop-blur lg:flex"
  >
    <p className="mb-2 text-sm font-semibold uppercase tracking-wide text-white/60">Folders</p>
    <button
      onClick={() => onSelect(undefined)}
      className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-sm transition ${
        !activeFolder ? 'bg-gradient-to-r from-accentStart to-accentEnd text-white shadow-glow' : 'bg-white/5 text-white/80 hover:bg-white/10'
      }`}
    >
      <Folder className="h-4 w-4" />
      All Photos
    </button>
    <div className="flex flex-col gap-2 overflow-y-auto pr-2">
      {folders.map((folder) => (
        <button
          key={folder.name}
          onClick={() => onSelect(folder.name)}
          className={`flex items-center justify-between rounded-2xl px-4 py-3 text-sm transition ${
            activeFolder === folder.name
              ? 'bg-gradient-to-r from-accentStart to-accentEnd text-white shadow-glow'
              : 'bg-white/5 text-white/80 hover:bg-white/10'
          }`}
        >
          <span className="flex items-center gap-2">
            <Folder className="h-4 w-4" />
            {folder.name}
          </span>
          <span className="text-xs text-white/60">{folder.photoCount}</span>
        </button>
      ))}
    </div>
  </motion.aside>
);

export default FolderSidebar;
