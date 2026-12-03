import React, { useState, useEffect } from 'react';
import { 
  Play, Folder, FolderOpen, Trash2, Edit2, Search, ExternalLink, HardDrive, 
  Check, Copy, RefreshCw, Terminal, AlertCircle, ChevronUp, ChevronDown, 
  ChevronsUp, ChevronsDown, CheckCircle, XCircle, LayoutGrid, List as ListIcon, 
  CheckSquare, Square 
} from 'lucide-react';
import { Category, VideoInfo, Language, PreferredPlayer, SortField, SortOrder, Theme } from '../types';
import { t } from '../translations';
import { launchPlayer, openContainingFolder, generateDirectCmd, PlayResult } from '../utils/playerLauncher';

interface VideoListProps {
  videos: VideoInfo[];
  categories: Category[];
  preferredPlayer: PreferredPlayer;
  onDelete: (id: string) => void;
  onUpdateTitle: (id: string, newTitle: string) => void;
  onUpdatePath: (id: string, newPath: string) => void;
  onBatchReplacePath: (fromStr: string, toStr: string) => void;
  onBulkDelete: (ids: string[]) => void;
  onMoveTop: (id: string) => void;
  onMoveUp: (id: string) => void;
  onMoveDown: (id: string) => void;
  onMoveBottom: (id: string) => void;
  onMoveCategory: (videoId: string, targetCategoryId: string) => void;
  onBulkMoveCategory: (videoIds: string[], targetCategoryId: string) => void;
  onCheckFilesExist: () => void;
  listSize: number;
  titleSize: number;
  lang: Language;
  showToast?: (message: string, isError?: boolean) => void;
  theme?: Theme;
}

export default function VideoList({
  videos,
  categories,
  preferredPlayer,
  onDelete,
  onUpdateTitle,
  onUpdatePath,
  onBatchReplacePath,
  onBulkDelete,
  onMoveTop,
  onMoveUp,
  onMoveDown,
  onMoveBottom,
  onMoveCategory,
  onBulkMoveCategory,
  onCheckFilesExist,
  listSize,
  titleSize,
  lang,
  showToast: propShowToast,
  theme = 'onyxblack',
}: VideoListProps) {
  const txt = t(lang).videoList;
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFormat, setFilterFormat] = useState<'ALL' | 'MKV'>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);

  // View Mode: Card (Grid) or List (Table)
  const [viewMode, setViewMode] = useState<'card' | 'list'>(() => {
    const saved = localStorage.getItem('solid_view_mode');
    return saved === 'list' || saved === 'card' ? saved : 'card';
  });

  // Card Columns Switcher (KNAVI style: 2, 3, 4, 5 columns)
  const [cardCols, setCardCols] = useState<number>(() => {
    const saved = localStorage.getItem('solid_card_cols');
    if (saved) {
      const n = parseInt(saved, 10);
      if (n >= 2 && n <= 5) return n;
    }
    return 3;
  });

  const handleCardColsChange = (cols: number) => {
    setCardCols(cols);
    localStorage.setItem('solid_card_cols', cols.toString());
  };

  // Table Column Resizing (Flip Handles with persistence & double-click reset)
  interface ListColWidths {
    order: number;
    play: number;
    category: number;
    format: number;
    date: number;
    actions: number;
  }

  const DEFAULT_COL_WIDTHS: ListColWidths = {
    order: 44,
    play: 70,
    category: 180,
    format: 100,
    date: 90,
    actions: 140,
  };

  const MIN_COL_WIDTHS: ListColWidths = {
    order: 36,
    play: 60,
    category: 90,
    format: 70,
    date: 75,
    actions: 110,
  };

  const [colWidths, setColWidths] = useState<ListColWidths>(() => {
    const saved = localStorage.getItem('solid_list_col_widths');
    if (saved) {
      try {
        return { ...DEFAULT_COL_WIDTHS, ...JSON.parse(saved) };
      } catch {}
    }
    return DEFAULT_COL_WIDTHS;
  });

  const [resizingCol, setResizingCol] = useState<keyof ListColWidths | null>(null);

  const handleResizeStart = (colKey: keyof ListColWidths, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth = colWidths[colKey];
    setResizingCol(colKey);

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      const minW = MIN_COL_WIDTHS[colKey];
      const newWidth = Math.max(minW, startWidth + delta);
      setColWidths((prev) => ({
        ...prev,
        [colKey]: newWidth,
      }));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setResizingCol(null);
      setColWidths((current) => {
        localStorage.setItem('solid_list_col_widths', JSON.stringify(current));
        return current;
      });
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleResetColWidth = (colKey: keyof ListColWidths) => {
    setColWidths((prev) => {
      const next = { ...prev, [colKey]: DEFAULT_COL_WIDTHS[colKey] };
      localStorage.setItem('solid_list_col_widths', JSON.stringify(next));
      return next;
    });
  };

  const gridColsTemplate = `32px ${colWidths.order}px ${colWidths.play}px minmax(200px, 1fr) ${colWidths.category}px ${colWidths.format}px ${colWidths.date}px ${colWidths.actions}px`;

  // Expanded description/path IDs for Card view
  const [expandedDescIds, setExpandedDescIds] = useState<Set<string>>(new Set());

  const handleViewModeChange = (mode: 'card' | 'list') => {
    setViewMode(mode);
    localStorage.setItem('solid_view_mode', mode);
  };

  const toggleExpandDesc = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedDescIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Sorting
  const [sortField, setSortField] = useState<SortField>('order');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');

  // Path Batch Replacement Bar State
  const [showPathReplaceBar, setShowPathReplaceBar] = useState(false);
  const [fromPathInput, setFromPathInput] = useState('D:\\Movies');
  const [toPathInput, setToPathInput] = useState('E:\\Movies');

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editingPathId, setEditingPathId] = useState<string | null>(null);
  const [editPath, setEditPath] = useState('');

  const showToast = (message: string, isError = false) => {
    if (propShowToast) {
      propShowToast(message, isError);
    }
  };

  const getCategoryName = (catId: string) => {
    const cat = categories.find((c) => c.id === catId);
    return cat ? cat.name : txt.uncategorized;
  };

  const handlePlayVideo = async (video: VideoInfo) => {
    const result: PlayResult = await launchPlayer(video, preferredPlayer);
    if (result.success) {
      showToast(result.message);
    } else {
      showToast(result.message, true);
    }
  };

  const handleDownloadDirectCmd = (video: VideoInfo) => {
    generateDirectCmd(video);
    showToast(`【${video.title}】直接起動ファイル (.cmd) を出力しました`);
  };

  const handleCopyPath = (pathText?: string) => {
    if (!pathText) return;
    navigator.clipboard.writeText(pathText);
    showToast('ファイルパスをクリップボードにコピーしました');
  };

  const handleExecutePathReplace = () => {
    if (!fromPathInput.trim()) return;
    onBatchReplacePath(fromPathInput.trim(), toPathInput.trim());
    showToast(`パス置換完了:「${fromPathInput}」→「${toPathInput}」`);
    setShowPathReplaceBar(false);
  };

  const startEdit = (video: VideoInfo) => {
    setEditingId(video.id);
    setEditTitle(video.title);
  };

  const saveEdit = () => {
    if (editingId && editTitle.trim()) {
      onUpdateTitle(editingId, editTitle.trim());
    }
    setEditingId(null);
  };

  const startEditPath = (video: VideoInfo) => {
    setEditingPathId(video.id);
    setEditPath(video.localPath || '');
  };

  const saveEditPath = () => {
    if (editingPathId) {
      onUpdatePath(editingPathId, editPath.trim());
    }
    setEditingPathId(null);
  };

  const toggleSelectAll = (filteredList: VideoInfo[]) => {
    if (selectedIds.size === filteredList.length && filteredList.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredList.map((v) => v.id)));
    }
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    onBulkDelete(Array.from(selectedIds));
    setSelectedIds(new Set());
    setShowBulkConfirm(false);
  };

  // Single Item Delete Confirmation Modal state
  const [deletingVideo, setDeletingVideo] = useState<VideoInfo | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && deletingVideo) {
        setDeletingVideo(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deletingVideo]);

  const handleConfirmDelete = () => {
    if (!deletingVideo) return;
    const title = deletingVideo.title;
    onDelete(deletingVideo.id);
    showToast(`「${title}」を削除しました`);
    setDeletingVideo(null);
  };

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // Filter & search & sort
  const filteredVideos = videos
    .filter((v) => {
      if (filterFormat === 'MKV') {
        const ext = (v.extension || v.originalName.split('.').pop() || '').toLowerCase();
        if (ext !== 'mkv') return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const catName = getCategoryName(v.categoryId).toLowerCase();
        const titleMatch = v.title.toLowerCase().includes(q);
        const catMatch = catName.includes(q);
        const pathMatch = (v.localPath || '').toLowerCase().includes(q);
        return titleMatch || catMatch || pathMatch;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortField === 'order') {
        const orderA = a.order ?? 0;
        const orderB = b.order ?? 0;
        return sortOrder === 'asc' ? orderA - orderB : orderB - orderA;
      }
      if (sortField === 'title') {
        return sortOrder === 'asc' 
          ? a.title.localeCompare(b.title) 
          : b.title.localeCompare(a.title);
      }
      if (sortField === 'category') {
        const catA = getCategoryName(a.categoryId);
        const catB = getCategoryName(b.categoryId);
        return sortOrder === 'asc' ? catA.localeCompare(catB) : catB.localeCompare(catA);
      }
      if (sortField === 'format') {
        const extA = (a.extension || '').toLowerCase();
        const extB = (b.extension || '').toLowerCase();
        return sortOrder === 'asc' ? extA.localeCompare(extB) : extB.localeCompare(extA);
      }
      if (sortField === 'date') {
        return sortOrder === 'asc' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt;
      }
      return 0;
    });

  const formatDate = (timestamp: number) => {
    const d = new Date(timestamp);
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  };

  return (
    <section className="flex-1 flex flex-col min-h-0 font-mono">
      {/* 03 Subheader info & filter bar */}
      <div className="text-[10px] text-text-dim mb-1.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span>03</span>
            <span className="font-bold text-text-bright tracking-wider uppercase">MOVIE DATABASE LIST</span>
          </div>

          <div className="h-3 w-[1px] bg-border-main" />

          {/* Quick format filter */}
          <div className={`flex border border-border-main p-0.5 ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-panel-bg'}`}>
            <button
              onClick={() => setFilterFormat('ALL')}
              className={`px-2 py-0.5 text-[9px] transition-colors ${
                filterFormat === 'ALL'
                  ? (theme === 'paper' ? 'bg-[#D95430] text-white font-bold shadow-xs' : (theme === 'paperlight' || theme === 'gray') ? 'bg-[#171717] text-white font-bold shadow-xs' : 'bg-border-light text-text-bright font-bold')
                  : (theme === 'paper' ? 'text-text-dim hover:text-text-normal' : 'text-text-dim')
              }`}
            >
              ALL
            </button>
            <button
              onClick={() => setFilterFormat('MKV')}
              className={`px-2 py-0.5 text-[9px] transition-colors ${
                filterFormat === 'MKV'
                  ? (theme === 'paper' ? 'bg-[#D95430] text-white font-bold shadow-xs' : (theme === 'paperlight' || theme === 'gray') ? 'bg-[#171717] text-white font-bold shadow-xs' : 'bg-border-light text-text-bright font-bold')
                  : (theme === 'paper' ? 'text-text-dim hover:text-text-normal' : 'text-text-dim')
              }`}
            >
              MKVのみ
            </button>
          </div>

          {/* Path drive replacer toggle button */}
          <button
            onClick={() => setShowPathReplaceBar(!showPathReplaceBar)}
            className={`px-2 py-0.5 border text-[9px] flex items-center gap-1 transition-colors ${
              showPathReplaceBar
                ? 'bg-border-light text-text-bright border-border-light font-bold'
                : 'border-border-main text-text-dim hover:text-text-normal'
            }`}
            title="映画が入っているドライブ（例: DドライブからEドライブ）を一括変更します"
          >
            <RefreshCw size={10} />
            <span>⟲ ドライブ/保存先パス一括変更</span>
          </button>

          {/* File existence check button */}
          <button
            onClick={onCheckFilesExist}
            className={`px-2 py-0.5 border border-border-main text-text-dim hover:text-text-bright hover:border-border-light text-[9px] flex items-center gap-1 transition-colors ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-panel-bg'}`}
            title="登録された全映画のファイルがPC内に存在するかチェックします"
          >
            <Search size={10} />
            <span>🔍 ファイル存在チェック</span>
          </button>
        </div>

        {/* Search, Selection, Sorting & View Switcher */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Search bar */}
          <div className="relative flex items-center">
            <Search size={11} className="absolute left-2 text-text-dim" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="SEARCH TITLE OR CATEGORY..."
              className={`pl-6 pr-2 py-0.5 text-[10px] border border-border-main text-text-bright w-48 lg:w-56 focus:border-border-light ${
                (theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-panel-bg'
              }`}
            />
          </div>

          {/* Select all toggle button */}
          {filteredVideos.length > 0 && (
            <button
              onClick={() => toggleSelectAll(filteredVideos)}
              className={`flex items-center gap-1 text-[10px] px-1.5 py-0.5 border border-border-main hover:border-border-light text-text-dim hover:text-text-bright transition-colors ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-panel-bg'}`}
              title={selectedIds.size === filteredVideos.length ? '全選択を解除' : 'すべての映画を選択'}
            >
              {selectedIds.size === filteredVideos.length && filteredVideos.length > 0 ? (
                <CheckSquare size={12} className="text-text-bright" />
              ) : (
                <Square size={12} className="text-text-dim" />
              )}
              <span>{selectedIds.size === filteredVideos.length && filteredVideos.length > 0 ? '全解除' : '全選択'}</span>
            </button>
          )}

          {/* Bulk actions */}
          {selectedIds.size > 0 && (
            <>
              {/* 一括カテゴリ移動 */}
              <div className="flex items-center gap-1.5 bg-panel-bg border border-blue-900/80 px-2 py-0.5 text-[10px]">
                <span className="text-blue-300 font-bold">選択 {selectedIds.size} 件を移動:</span>
                <select
                  onChange={(e) => {
                    const targetCatId = e.target.value;
                    if (targetCatId) {
                      const count = selectedIds.size;
                      onBulkMoveCategory(Array.from(selectedIds), targetCatId);
                      const targetCat = categories.find((c) => c.id === targetCatId);
                      showToast(`選択した ${count} 件の映画を「${targetCat?.name || '指定カテゴリ'}」へ一括移動しました`);
                      setSelectedIds(new Set());
                      e.target.value = '';
                    }
                  }}
                  className="bg-base-bg border border-border-main text-text-bright text-[10px] px-1.5 py-0.5 cursor-pointer focus:outline-none focus:border-blue-500 font-mono"
                >
                  <option value="">-- 移動先カテゴリを選択 --</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id} className="bg-panel-bg text-text-bright">
                      ■ {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 一括削除 */}
              {showBulkConfirm ? (
                <div className="flex items-center gap-1.5 bg-red-950/40 border border-red-800 px-2 py-0.5">
                  <span className="text-red-400 font-bold text-[10px]">{txt.deleteConfirm(selectedIds.size)}</span>
                  <button
                    onClick={handleBulkDelete}
                    className="bg-red-600 text-white px-2 py-0.5 text-[10px] hover:bg-red-700"
                  >
                    {txt.yes}
                  </button>
                  <button
                    onClick={() => setShowBulkConfirm(false)}
                    className="text-text-dim hover:text-text-bright px-1 text-[10px]"
                  >
                    {txt.no}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowBulkConfirm(true)}
                  className="flex items-center gap-1 text-red-400 border border-red-800 hover:bg-red-950/40 px-2 py-0.5 text-[10px]"
                >
                  <Trash2 size={11} />
                  <span>{txt.deleteSelected(selectedIds.size)}</span>
                </button>
              )}
            </>
          )}

          {/* Card Columns Switcher (KNAVI style: 2 | 3 | 4 | 5) */}
          {viewMode === 'card' && (
            <div className="flex items-center gap-1 text-[10px] text-text-dim">
              <span className="font-bold">列:</span>
              <div className={`flex border border-border-main p-0.5 ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-base-bg'}`}>
                {[2, 3, 4, 5].map((cols) => {
                  const isSelected = cardCols === cols;
                  return (
                    <button
                      key={cols}
                      onClick={() => handleCardColsChange(cols)}
                      className={`px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
                        isSelected
                          ? (theme === 'paper'
                              ? 'bg-[#D95430] text-white shadow-xs'
                              : (theme === 'paperlight' || theme === 'gray')
                                ? 'bg-[#171717] text-white shadow-xs'
                                : 'bg-border-main text-text-bright font-bold')
                          : (theme === 'paper' ? 'text-text-dim hover:text-text-normal' : 'text-text-dim hover:text-text-normal')
                      }`}
                      title={`${cols}列で表示`}
                    >
                      {cols}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sort Dropdown (KNAVI style) */}
          <div className="flex items-center gap-1 text-[10px] text-text-dim ml-auto">
            <span className="font-bold">並び替え:</span>
            <select
              value={`${sortField}_${sortOrder}`}
              onChange={(e) => {
                const parts = e.target.value.split('_');
                const field = parts[0] as SortField;
                const order = parts[1] as SortOrder;
                setSortField(field);
                setSortOrder(order);
              }}
              className={`h-6 border border-border-main text-text-bright text-[10px] px-1.5 outline-none font-bold cursor-pointer ${
                (theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-base-bg'
              }`}
            >
              <option value="order_asc">登録順（並び順）</option>
              <option value="title_asc">タイトル昇順 (A-Z)</option>
              <option value="title_desc">タイトル降順 (Z-A)</option>
              <option value="category_asc">カテゴリ順</option>
              <option value="format_asc">形式順</option>
              <option value="date_desc">登録日 (新しい順)</option>
              <option value="date_asc">登録日 (古い順)</option>
            </select>
          </div>

          {/* View Mode Switcher: Card [LayoutGrid] / List [ListIcon] (KNAVI style) */}
          <div className={`h-6 inline-flex items-stretch border border-border-main divide-x divide-border-main box-border ${
            (theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-base-bg'
          }`}>
            <button
              onClick={() => handleViewModeChange('card')}
              className={`px-1.5 flex items-center justify-center transition-colors ${
                viewMode === 'card'
                  ? (theme === 'paper' ? 'bg-[#D95430] text-white font-bold' : (theme === 'paperlight' || theme === 'gray') ? 'bg-[#171717] text-white font-bold' : 'bg-border-main text-text-bright')
                  : 'text-text-dim hover:text-text-normal'
              }`}
              title="カード表示"
            >
              <LayoutGrid size={13} />
            </button>
            <button
              onClick={() => handleViewModeChange('list')}
              className={`px-1.5 flex items-center justify-center transition-colors ${
                viewMode === 'list'
                  ? (theme === 'paper' ? 'bg-[#D95430] text-white font-bold' : (theme === 'paperlight' || theme === 'gray') ? 'bg-[#171717] text-white font-bold' : 'bg-border-main text-text-bright')
                  : 'text-text-dim hover:text-text-normal'
              }`}
              title="リスト表示"
            >
              <ListIcon size={13} />
            </button>
          </div>

          <span className="text-[10px] text-text-dim whitespace-nowrap">
            TOTAL: <strong className="text-text-bright">{filteredVideos.length}</strong>
          </span>
        </div>
      </div>

      {/* Path Batch Replacement Bar */}
      {showPathReplaceBar && (
        <div className="mb-2 p-2 bg-base-bg border border-border-main flex flex-wrap items-center gap-2 text-[11px] animate-fade-in">
          <HardDrive size={13} className="text-blue-400 shrink-0" />
          <span className="text-text-dim">保存先置換:</span>
          <input
            type="text"
            value={fromPathInput}
            onChange={(e) => setFromPathInput(e.target.value)}
            className={`px-2 py-0.5 border border-border-main text-text-bright w-32 font-mono text-[10px] ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-panel-bg'}`}
            placeholder="置換前 (例: D:\Movies)"
          />
          <span className="text-text-dim">→</span>
          <input
            type="text"
            value={toPathInput}
            onChange={(e) => setToPathInput(e.target.value)}
            className={`px-2 py-0.5 border border-border-main text-text-bright w-32 font-mono text-[10px] ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-panel-bg'}`}
            placeholder="置換後 (例: E:\Movies)"
          />
          <button
            onClick={handleExecutePathReplace}
            className="px-2.5 py-0.5 bg-border-main hover:bg-border-light text-text-bright font-bold border border-border-light text-[10px]"
          >
            全映画のパスを一括変更
          </button>
          <span className="text-[10px] text-text-dim ml-auto">
            ※実際の映画ファイルがある場所（Eドライブなど）に合わせて一括修正できます
          </span>
        </div>
      )}

      {/* Main Container: Card View or Table List View */}
      <div 
        style={{ backgroundColor: (theme === 'paper' || theme === 'paperlight' || theme === 'gray') && viewMode === 'list' ? '#ffffff' : undefined }}
        className={`flex-1 border border-border-main flex flex-col overflow-hidden relative ${
          (theme === 'paper' || theme === 'paperlight' || theme === 'gray') && viewMode === 'list' ? 'bg-white' : 'bg-panel-bg'
        }`}
      >
        {viewMode === 'card' ? (
          /* CARD VIEW (KNAVI-Style High-Contrast Technical Cards) */
          <div className="flex-1 overflow-y-auto min-h-0 p-3 scrollbar-thin">
            {filteredVideos.length === 0 ? (
              <div className="p-12 text-center text-text-dim text-xs flex flex-col items-center justify-center gap-2">
                <Folder size={24} className="opacity-30" />
                <div>登録されている映画データがありません</div>
              </div>
            ) : (
              <div 
                className="grid gap-3 pb-4"
                style={{
                  gridTemplateColumns: `repeat(${cardCols}, minmax(0, 1fr))`
                }}
              >
                {filteredVideos.map((video, idx) => {
                  const ext = video.extension || (video.originalName.split('.').pop() || 'MKV').toUpperCase();
                  const isMkv = ext === 'MKV';
                  const isSelected = selectedIds.has(video.id);
                  const isExpanded = expandedDescIds.has(video.id);

                  return (
                    <div
                      key={video.id}
                      className={`group relative flex flex-col justify-between border transition-all shadow-sm p-3 ${
                        (theme === 'paper' || theme === 'paperlight' || theme === 'gray')
                          ? (isSelected
                              ? (theme === 'paper' ? 'border-[#D95430] ring-1 ring-[#D95430] bg-[#faf8f5]' : 'border-[#171717] ring-1 ring-[#171717] bg-[#f5f5f5]')
                              : 'border-border-main hover:border-border-light bg-white')
                          : (isSelected
                              ? 'border-border-light ring-1 ring-border-light bg-border-main/20'
                              : 'border-border-main hover:border-border-light bg-base-bg/40 hover:bg-base-bg/90')
                      }`}
                    >
                      {/* Top section: Header, Title, Spec, Path */}
                      <div>
                        {/* 1. Card Top (Checkbox, Format Badge, Order, Action Buttons) */}
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleSelect(video.id)}
                              className="text-text-dim hover:text-text-bright transition-colors"
                              title={isSelected ? '選択解除' : '選択'}
                            >
                              {isSelected ? (
                                <CheckSquare size={14} className="text-text-bright" />
                              ) : (
                                <Square size={14} className="text-text-dim" />
                              )}
                            </button>

                            <span
                              className={`font-mono font-black tracking-widest px-1.5 py-0.5 border text-[10px] select-none ${
                                isMkv ? 'border-blue-700 bg-blue-950/70 text-blue-200' : 'border-border-main bg-white text-black'
                              }`}
                              title={`フォーマット: ${ext}`}
                            >
                              {ext}
                            </span>

                            <span className={`font-mono text-[9px] px-1 py-0.5 border border-border-main text-text-dim select-none ${theme === 'paper' ? 'bg-[#F2EFE6]' : 'bg-base-bg'}`}>
                              #{idx + 1}
                            </span>
                          </div>

                          {/* Top Right Action Bar */}
                          <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                            {/* Reorder Buttons */}
                            <div className="flex items-center gap-0.5 border-r border-border-main/50 pr-1 mr-0.5">
                              <button
                                onClick={() => onMoveTop(video.id)}
                                disabled={idx === 0}
                                className={`p-0.5 hover:text-text-bright ${idx === 0 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                                title="一番上へ移動"
                              >
                                <ChevronsUp size={11} />
                              </button>
                              <button
                                onClick={() => onMoveUp(video.id)}
                                disabled={idx === 0}
                                className={`p-0.5 hover:text-text-bright ${idx === 0 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                                title="1つ上へ移動"
                              >
                                <ChevronUp size={11} />
                              </button>
                              <button
                                onClick={() => onMoveDown(video.id)}
                                disabled={idx === filteredVideos.length - 1}
                                className={`p-0.5 hover:text-text-bright ${idx === filteredVideos.length - 1 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                                title="1つ下へ移動"
                              >
                                <ChevronDown size={11} />
                              </button>
                              <button
                                onClick={() => onMoveBottom(video.id)}
                                disabled={idx === filteredVideos.length - 1}
                                className={`p-0.5 hover:text-text-bright ${idx === filteredVideos.length - 1 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                                title="一番下へ移動"
                              >
                                <ChevronsDown size={11} />
                              </button>
                            </div>

                            <button
                              onClick={() => handleCopyPath(video.localPath || video.originalName)}
                              className={`w-6 h-6 flex items-center justify-center text-text-dim hover:text-text-bright border border-border-main hover:border-border-light transition-colors ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white hover:bg-neutral-100' : 'bg-base-bg'}`}
                              title="ファイルパスをコピー"
                            >
                              <Copy size={11} />
                            </button>
                            <button
                              onClick={() => startEdit(video)}
                              className={`w-6 h-6 flex items-center justify-center text-text-dim hover:text-text-bright border border-border-main hover:border-border-light transition-colors ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white hover:bg-neutral-100' : 'bg-base-bg'}`}
                              title="タイトル編集"
                            >
                              <Edit2 size={11} />
                            </button>
                            <button
                              onClick={() => setDeletingVideo(video)}
                              className={`w-6 h-6 flex items-center justify-center text-text-dim hover:text-red-400 border border-border-main hover:border-red-800 transition-colors ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white hover:bg-neutral-100' : 'bg-base-bg'}`}
                              title="削除"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>

                        {/* 2. Movie Title (Large & Bold, like KNAVI Stock Name) */}
                        <div className="mb-2">
                          {editingId === video.id ? (
                            <input
                              className="w-full bg-panel-bg border border-border-main text-text-bright px-2 py-1 text-sm focus:outline-none font-bold"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              onBlur={saveEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveEdit();
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              autoFocus
                            />
                          ) : (
                            <div className="flex items-baseline justify-between gap-2">
                              <span
                                style={{ fontSize: `${titleSize}px` }}
                                className="text-text-bright font-black leading-snug tracking-wide hover:underline cursor-pointer line-clamp-2"
                                onClick={() => handlePlayVideo(video)}
                                onDoubleClick={() => startEdit(video)}
                                title={`${video.title} - クリックで再生 (ダブルクリックで編集)`}
                              >
                                {video.title}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* 3. Specs / Status Row (like Price & Limit Row in KNAVI) */}
                        <div className={`flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 px-2.5 py-1.5 border border-border-main mb-2.5 font-mono text-[10px] ${theme === 'paper' ? 'bg-[#F2EFE6]' : 'bg-base-bg/70'}`}>
                          <div className="flex items-center gap-1.5">
                            <span className="text-text-dim">容量:</span>
                            <span className="font-bold text-text-bright">{video.fileSize || '---'}</span>
                          </div>

                          <div className="flex items-center gap-1 text-text-dim border-l border-border-main pl-2">
                            <span className="opacity-80">状態:</span>
                            {video.exists === false ? (
                              <span className="text-red-400 font-bold flex items-center gap-0.5" title="実在ファイルが見つかりません">
                                <XCircle size={11} /> 未検出
                              </span>
                            ) : (
                              <span className="text-emerald-400 font-bold flex items-center gap-0.5" title="実在ファイルを確認済">
                                <CheckCircle size={11} /> 正常
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 text-[10px] ml-auto">
                            <span className="text-text-dim">登録日:</span>
                            <span className="text-text-bright font-mono">{formatDate(video.createdAt)}</span>
                          </div>
                        </div>

                        {/* 4. Path & Details Preview Box (like Company Overview in KNAVI) */}
                        <div className={`border border-border-main/50 p-2.5 mb-2.5 min-h-[58px] transition-colors rounded-xs flex flex-col justify-center relative ${theme === 'paper' ? 'bg-[#F2EFE6]/60' : 'bg-base-bg/40'}`}>
                          <div className="flex items-center justify-between mb-1 text-[10px]">
                            <div className="text-text-dim font-bold tracking-wider flex items-center gap-1">
                              <HardDrive size={11} className="opacity-70" />
                              <span>[ ファイルパス・保存先情報 ]</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => toggleExpandDesc(video.id, e)}
                              className={`text-[9px] font-mono text-text-dim hover:text-text-bright px-1.5 py-0.5 border border-border-main/60 rounded-xs transition-colors shrink-0 ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-base-bg'}`}
                            >
                              {isExpanded ? '折りたたむ' : '全文表示'}
                            </button>
                          </div>

                          {editingPathId === video.id ? (
                            <input
                              className="px-1 py-0.5 bg-panel-bg border border-border-main text-text-bright font-mono w-full text-[10px]"
                              value={editPath}
                              onChange={(e) => setEditPath(e.target.value)}
                              onBlur={saveEditPath}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveEditPath();
                                if (e.key === 'Escape') setEditingPathId(null);
                              }}
                              autoFocus
                            />
                          ) : (
                            <p
                              onDoubleClick={() => startEditPath(video)}
                              onClick={() => handleCopyPath(video.localPath || video.originalName)}
                              className={`text-text-normal font-mono leading-relaxed break-all cursor-pointer hover:text-text-bright text-[10px] ${
                                isExpanded ? 'line-clamp-none max-h-48 overflow-y-auto pr-1' : 'line-clamp-2'
                              }`}
                              title="クリックでパスをコピー（ダブルクリックで編集）"
                            >
                              {video.localPath || video.originalName}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* 5. Card Footer (Category Dropdown + Play Action Button) */}
                      <div className="flex items-center justify-between border-t border-border-main pt-2.5 mt-1 text-[10px] text-text-dim">
                        <div className="flex items-center gap-1.5 flex-1 min-w-0 mr-2">
                          <Folder size={11} className="shrink-0 text-text-dim" />
                          <select
                            value={video.categoryId}
                            onChange={(e) => onMoveCategory(video.id, e.target.value)}
                            className={`border border-border-main text-text-normal hover:border-border-light py-0.5 px-1.5 cursor-pointer focus:outline-none text-[10px] truncate max-w-[150px] font-mono ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-base-bg'}`}
                            title="カテゴリを変更（移動）します"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id} className="bg-panel-bg text-text-bright">
                                ■ {c.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleDownloadDirectCmd(video)}
                            className={`px-2 py-1 hover:bg-border-light text-text-dim hover:text-text-bright border border-border-main transition-colors text-[9px] font-bold ${(theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : 'bg-base-bg'}`}
                            title="直接起動ファイル (.cmd) を出力"
                          >
                            CMD
                          </button>

                          <button
                            onClick={() => handlePlayVideo(video)}
                            className={`px-3 py-1 border font-bold flex items-center gap-1.5 transition-colors text-[10px] ${
                              theme === 'paper'
                                ? 'bg-[#D95430] hover:bg-[#c24523] text-white border-[#c24523] shadow-xs'
                                : (theme === 'paperlight' || theme === 'gray')
                                  ? 'bg-[#171717] hover:bg-[#333333] text-white border-[#171717] shadow-xs'
                                  : 'bg-border-main hover:bg-text-bright hover:text-base-bg text-text-bright border-border-light'
                            }`}
                            title="KMPlayer / PotPlayer で直接再生"
                          >
                            <Play size={10} className="fill-current ml-0.5" />
                            <span>再生開始</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* LIST VIEW (Table Header & Rows) */
          <>
            {/* Table Header with Flip Handles */}
            <div 
              style={{ 
                backgroundColor: theme === 'paper' ? '#EBE4D5' : theme === 'gray' ? '#d2d2d2' : theme === 'paperlight' ? '#f5f5f5' : undefined,
                gridTemplateColumns: gridColsTemplate,
              }}
              className={`grid gap-2 p-2 border-b border-border-main text-[10px] text-text-dim font-bold items-center select-none ${
                theme === 'paper' ? 'bg-[#EBE4D5]' : 'bg-base-bg'
              }`}
            >
              {/* Checkbox */}
              <div className="flex justify-center">
                <input
                  type="checkbox"
                  checked={filteredVideos.length > 0 && selectedIds.size === filteredVideos.length}
                  onChange={() => toggleSelectAll(filteredVideos)}
                  className="cursor-pointer"
                />
              </div>

              {/* 順序 */}
              <div 
                onClick={() => handleToggleSort('order')}
                className="relative flex items-center justify-center gap-1 cursor-pointer hover:text-text-bright group/col h-full pr-1.5"
                title="手動並び替え順で表示 (ドラッグで幅調整 / ダブルクリックで初期化)"
              >
                <span>順序</span>
                <span className="text-[9px]">{sortField === 'order' ? (sortOrder === 'asc' ? '◆' : '◇') : '⇅'}</span>
                <div
                  onMouseDown={(e) => handleResizeStart('order', e)}
                  onDoubleClick={(e) => { e.stopPropagation(); handleResetColWidth('order'); }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center group-hover/col:bg-border-light/40 z-20 select-none"
                  title="ドラッグで幅調整 (ダブルクリックで初期化)"
                >
                  <div className={`w-[2px] h-3.5 ${resizingCol === 'order' ? 'bg-[#D95430]' : 'bg-border-light/60 group-hover/col:bg-text-bright'}`} />
                </div>
              </div>

              {/* PLAY */}
              <div className="relative text-center flex items-center justify-center group/col h-full pr-1.5">
                <span>PLAY</span>
                <div
                  onMouseDown={(e) => handleResizeStart('play', e)}
                  onDoubleClick={(e) => { e.stopPropagation(); handleResetColWidth('play'); }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center group-hover/col:bg-border-light/40 z-20 select-none"
                  title="ドラッグで幅調整 (ダブルクリックで初期化)"
                >
                  <div className={`w-[2px] h-3.5 ${resizingCol === 'play' ? 'bg-[#D95430]' : 'bg-border-light/60 group-hover/col:bg-text-bright'}`} />
                </div>
              </div>

              {/* TITLE / FILE INFO */}
              <div 
                onClick={() => handleToggleSort('title')}
                className="cursor-pointer hover:text-text-bright flex items-center gap-1 min-w-0"
              >
                <span className="truncate">TITLE / FILE INFO</span>
                <span className="text-[9px] shrink-0">{sortField === 'title' ? (sortOrder === 'asc' ? '▲' : '▼') : '⇅'}</span>
              </div>

              {/* CATEGORY (移動) - 【フリップハンドル付き】 */}
              <div 
                onClick={() => handleToggleSort('category')}
                className="relative cursor-pointer hover:text-text-bright flex items-center justify-between group/col h-full pr-2"
                title="カテゴリ順並び替え (右端のバーをドラッグで幅を自由調整 / ダブルクリックで初期化)"
              >
                <div className="flex items-center gap-1 truncate">
                  <span className="truncate font-bold">CATEGORY (移動)</span>
                  <span className="text-[9px] shrink-0">{sortField === 'category' ? (sortOrder === 'asc' ? '▲' : '▼') : '⇅'}</span>
                </div>
                {/* フリップハンドル */}
                <div
                  onMouseDown={(e) => handleResizeStart('category', e)}
                  onDoubleClick={(e) => { e.stopPropagation(); handleResetColWidth('category'); }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center group-hover/col:bg-border-light/40 z-20 select-none"
                  title="ドラッグで列幅調整 (ダブルクリックで初期化)"
                >
                  <div 
                    className={`w-[2px] h-3.5 transition-colors ${
                      resizingCol === 'category' 
                        ? (theme === 'paper' ? 'bg-[#D95430]' : 'bg-text-bright') 
                        : (theme === 'paper' ? 'bg-[#73634F]/50 group-hover/col:bg-[#D95430]' : 'bg-border-light/60 group-hover/col:bg-text-bright')
                    }`} 
                  />
                </div>
              </div>

              {/* FORMAT */}
              <div 
                onClick={() => handleToggleSort('format')}
                className="relative text-center cursor-pointer hover:text-text-bright flex items-center justify-center gap-1 group/col h-full pr-1.5"
                title="形式順並び替え (ドラッグで幅調整 / ダブルクリックで初期化)"
              >
                <span>FORMAT</span>
                <span className="text-[9px]">{sortField === 'format' ? (sortOrder === 'asc' ? '▲' : '▼') : '⇅'}</span>
                <div
                  onMouseDown={(e) => handleResizeStart('format', e)}
                  onDoubleClick={(e) => { e.stopPropagation(); handleResetColWidth('format'); }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center group-hover/col:bg-border-light/40 z-20 select-none"
                  title="ドラッグで幅調整 (ダブルクリックで初期化)"
                >
                  <div className={`w-[2px] h-3.5 ${resizingCol === 'format' ? 'bg-[#D95430]' : 'bg-border-light/60 group-hover/col:bg-text-bright'}`} />
                </div>
              </div>

              {/* DATE */}
              <div 
                onClick={() => handleToggleSort('date')}
                className="relative text-right cursor-pointer hover:text-text-bright flex items-center justify-end gap-1 group/col h-full pr-2"
                title="登録日順並び替え (ドラッグで幅調整 / ダブルクリックで初期化)"
              >
                <span>DATE</span>
                <span className="text-[9px]">{sortField === 'date' ? (sortOrder === 'asc' ? '▲' : '▼') : '⇅'}</span>
                <div
                  onMouseDown={(e) => handleResizeStart('date', e)}
                  onDoubleClick={(e) => { e.stopPropagation(); handleResetColWidth('date'); }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center group-hover/col:bg-border-light/40 z-20 select-none"
                  title="ドラッグで幅調整 (ダブルクリックで初期化)"
                >
                  <div className={`w-[2px] h-3.5 ${resizingCol === 'date' ? 'bg-[#D95430]' : 'bg-border-light/60 group-hover/col:bg-text-bright'}`} />
                </div>
              </div>

              {/* ACTION */}
              <div className="relative text-center flex items-center justify-center group/col h-full">
                <span>ACTION</span>
                <div
                  onMouseDown={(e) => handleResizeStart('actions', e)}
                  onDoubleClick={(e) => { e.stopPropagation(); handleResetColWidth('actions'); }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-0 bottom-0 w-3 -mr-1.5 cursor-col-resize flex items-center justify-center group-hover/col:bg-border-light/40 z-20 select-none"
                  title="ドラッグで幅調整 (ダブルクリックで初期化)"
                >
                  <div className={`w-[2px] h-3.5 ${resizingCol === 'actions' ? 'bg-[#D95430]' : 'bg-border-light/60 group-hover/col:bg-text-bright'}`} />
                </div>
              </div>
            </div>

            {/* Table Body */}
            <div 
              style={{ backgroundColor: (theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? '#ffffff' : undefined }}
              className={`flex-1 overflow-y-auto divide-y divide-border-main/40 ${
                (theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white' : ''
              }`}
            >
              {filteredVideos.length === 0 ? (
                <div className="p-12 text-center text-text-dim text-xs flex flex-col items-center justify-center gap-2">
                  <Folder size={24} className="opacity-30" />
                  <div>登録されている映画データがありません</div>
                </div>
              ) : (
                filteredVideos.map((video, idx) => {
                  const ext = video.extension || (video.originalName.split('.').pop() || 'MKV').toUpperCase();
                  const isMkv = ext === 'MKV';

                  return (
                    <div
                      key={video.id}
                      style={{ 
                        backgroundColor: theme === 'paper' ? '#ffffff' : undefined,
                        gridTemplateColumns: gridColsTemplate,
                      }}
                      className={`grid gap-2 px-2 py-1.5 items-center group transition-colors ${
                        (theme === 'paper' || theme === 'paperlight' || theme === 'gray') ? 'bg-white hover:bg-[#f5f5f5]' : 'hover:bg-base-bg/80'
                      }`}
                    >
                      {/* Checkbox */}
                      <div className="flex justify-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(video.id)}
                          onChange={() => toggleSelect(video.id)}
                          className="cursor-pointer"
                        />
                      </div>

                      {/* 順序 (No. 表示) */}
                      <div className="text-center font-mono text-[10px] text-text-dim select-none">
                        {idx + 1}
                      </div>

                      {/* Play & CMD Button */}
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => handlePlayVideo(video)}
                          className={`w-6 h-5 flex items-center justify-center border transition-colors ${
                            theme === 'paper'
                              ? 'bg-[#D95430] hover:bg-[#c24523] text-white border-[#c24523]'
                              : (theme === 'paperlight' || theme === 'gray')
                                ? 'bg-[#171717] hover:bg-[#333333] text-white border-[#171717]'
                                : 'bg-border-main hover:bg-text-bright hover:text-base-bg text-text-bright border-border-light'
                          }`}
                          title="KMPlayer / PotPlayer で直接再生"
                        >
                          <Play size={10} className="ml-0.5 fill-current" />
                        </button>
                        <button
                          onClick={() => handleDownloadDirectCmd(video)}
                          className="w-7 h-5 flex items-center justify-center bg-base-bg hover:bg-border-light text-text-dim hover:text-text-bright border border-border-main transition-colors text-[9px] font-bold"
                          title="直接起動ファイル (.cmd) を出力"
                        >
                          CMD
                        </button>
                      </div>

                      {/* Title & Local Path */}
                      <div className="flex flex-col min-w-0 pr-2">
                        {editingId === video.id ? (
                          <input
                            className="px-1 py-0.5 bg-black border border-border-main text-text-bright text-xs w-full"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onBlur={saveEdit}
                            onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                            autoFocus
                          />
                        ) : (
                          <div className="flex items-center gap-1.5 truncate">
                            <span
                              style={{ fontSize: `${titleSize}px` }}
                              className="text-text-bright font-bold truncate cursor-pointer hover:underline"
                              onDoubleClick={() => startEdit(video)}
                              onClick={() => handlePlayVideo(video)}
                              title={`${video.title} - クリックで再生 (ダブルクリックで名前編集)`}
                            >
                              {video.title}
                            </span>
                          </div>
                        )}

                        {/* Local File Path line (Fixed 10px size) */}
                        {editingPathId === video.id ? (
                          <input
                            className="px-1 py-0.5 mt-0.5 bg-black border border-border-main text-text-dim font-mono w-full text-[10px]"
                            value={editPath}
                            onChange={(e) => setEditPath(e.target.value)}
                            onBlur={saveEditPath}
                            onKeyDown={(e) => e.key === 'Enter' && saveEditPath()}
                            autoFocus
                          />
                        ) : (
                          <div
                            className="text-[10px] text-text-dim font-mono truncate cursor-pointer hover:text-text-normal flex items-center gap-1 mt-0.5"
                            onDoubleClick={() => startEditPath(video)}
                            title="ダブルクリックでパスを編集"
                          >
                            <HardDrive size={10} className="shrink-0 opacity-50" />
                            <span className="truncate">{video.localPath || video.originalName}</span>
                            {video.exists === true && (
                              <span title="ファイル存在確認済" className="text-emerald-400 shrink-0">✓</span>
                            )}
                            {video.exists === false && (
                              <span title="ファイルが見つかりません" className="text-red-400 shrink-0 font-bold">✗</span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Category dropdown (Instant Move) */}
                      <div className="flex items-center">
                        <select
                          value={video.categoryId}
                          onChange={(e) => onMoveCategory(video.id, e.target.value)}
                          style={{ fontSize: `${Math.max(10, listSize - 4)}px` }}
                          className="w-full bg-base-bg border border-border-main text-text-normal hover:border-border-light py-1 px-1.5 cursor-pointer focus:outline-none focus:border-text-dim"
                          title="カテゴリを変更（移動）します"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id} className="bg-panel-bg text-text-bright">
                              ■ {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Format & Size */}
                      <div className="flex flex-col items-center justify-center">
                        <span
                          className={`px-1.5 py-0.2 text-[9px] font-bold border ${
                            isMkv
                              ? 'bg-blue-950/60 text-blue-300 border-blue-800'
                              : 'bg-base-bg text-text-dim border-border-main'
                          }`}
                        >
                          {ext}
                        </span>
                        {video.fileSize && (
                          <span className="text-[9px] text-text-dim mt-0.5 font-mono">{video.fileSize}</span>
                        )}
                      </div>

                      {/* Date */}
                      <div className="text-right text-[10px] text-text-dim font-mono">
                        {formatDate(video.createdAt)}
                      </div>

                      {/* Actions */}
                      <div className="flex items-center justify-center gap-1">
                        {/* 並び替え操作ボタン群 (カラー無し・モノクロ標準) */}
                        <div className="flex items-center gap-0.5 border-r border-border-main/50 pr-1 mr-0.5">
                          <button
                            onClick={() => onMoveTop(video.id)}
                            disabled={idx === 0}
                            className={`p-0.5 hover:text-text-bright ${idx === 0 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                            title="一番上（最上段）へ移動"
                          >
                            <ChevronsUp size={11} />
                          </button>
                          <button
                            onClick={() => onMoveUp(video.id)}
                            disabled={idx === 0}
                            className={`p-0.5 hover:text-text-bright ${idx === 0 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                            title="1つ上に移動"
                          >
                            <ChevronUp size={11} />
                          </button>
                          <button
                            onClick={() => onMoveDown(video.id)}
                            disabled={idx === filteredVideos.length - 1}
                            className={`p-0.5 hover:text-text-bright ${idx === filteredVideos.length - 1 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                            title="1つ下に移動"
                          >
                            <ChevronDown size={11} />
                          </button>
                          <button
                            onClick={() => onMoveBottom(video.id)}
                            disabled={idx === filteredVideos.length - 1}
                            className={`p-0.5 hover:text-text-bright ${idx === filteredVideos.length - 1 ? 'opacity-20 cursor-not-allowed' : 'text-text-dim hover:opacity-100'}`}
                            title="一番下（最下段）へ移動"
                          >
                            <ChevronsDown size={11} />
                          </button>
                        </div>

                        <button
                          onClick={() => handleCopyPath(video.localPath || video.originalName)}
                          className="p-1 text-text-dim hover:text-text-bright hover:bg-base-bg transition-colors"
                          title="ファイルパスをコピー"
                        >
                          <Copy size={11} />
                        </button>
                        <button
                          onClick={() => startEdit(video)}
                          className="p-1 text-text-dim hover:text-text-bright hover:bg-base-bg transition-colors"
                          title="タイトル・パス編集"
                        >
                          <Edit2 size={11} />
                        </button>
                        <button
                          onClick={() => setDeletingVideo(video)}
                          className="p-1 text-text-dim hover:text-red-400 hover:bg-base-bg transition-colors"
                          title="この映画を削除"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* Single Item Delete Confirmation Dialog (Modal) */}
      {deletingVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-fade-in font-mono"
          onClick={() => setDeletingVideo(null)}
        >
          <div
            className="bg-panel-bg border border-border-light p-5 max-w-md w-full shadow-2xl flex flex-col gap-3 text-text-bright"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-red-400 font-bold text-xs tracking-wider border-b border-border-main pb-2">
              <Trash2 size={14} className="shrink-0" />
              <span>[ 映画データの削除確認 ]</span>
            </div>

            <div className="text-xs text-text-normal leading-relaxed my-1">
              以下の映画データをリストから削除しますか？
              <div className="mt-2 p-2.5 bg-base-bg border border-border-main font-bold text-text-bright break-all select-all">
                {deletingVideo.title}
              </div>
              <div className="mt-2 text-[10px] text-text-dim">
                ※ PC内の実際の動画ファイル（実体）は削除されません（登録リストからの除外のみ）。
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-2 pt-2 border-t border-border-main/50">
              <button
                type="button"
                onClick={() => setDeletingVideo(null)}
                className="px-3 py-1.5 text-xs text-text-dim hover:text-text-bright border border-border-main hover:border-border-light bg-base-bg transition-colors font-bold cursor-pointer"
              >
                取消 (キャンセル)
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                autoFocus
              >
                <Trash2 size={12} />
                <span>削除する</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
