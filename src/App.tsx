import {
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import './styles.css';
import { defaultTemplate, templates } from './data/templates';
import type { CardElement, CardImage, CardProject, SideName } from './types';
import { exportCardPdf, type PrintLayout } from './lib/pdf';
import {
  deleteSavedProject,
  loadDraftProject,
  loadGallery,
  loadSavedProjects,
  persistDraftProject,
  persistGallery,
  upsertSavedProject,
  type GalleryAsset,
  type SavedProjectRecord,
} from './lib/storage';
import { createCardImage, createProject, createTextElement } from './lib/project';

const loadInitialProject = (): CardProject => {
  const draft = loadDraftProject();
  if (draft) return draft;
  const records = loadSavedProjects();
  return records[0]?.project ?? createProject();
};
type CanvasMode = 'single' | 'dual';

function App() {
  const [project, setProject] = useState<CardProject>(() => loadInitialProject());
  const [activeSide, setActiveSide] = useState<SideName>('front');
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('dual');
  const [printLayout, setPrintLayout] = useState<PrintLayout>('double');
  const [activeCardSlot, setActiveCardSlot] = useState<0 | 1>(0);
  const imageViewportRef = useRef<HTMLDivElement | null>(null);
  const frontUploadRef = useRef<HTMLInputElement | null>(null);
  const dragImageSrcRef = useRef<string | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1, height: 1 });
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>([]);
  const [statusMessage, setStatusMessage] = useState('準備完了');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<CardProject[]>([]);
  const [redoStack, setRedoStack] = useState<CardProject[]>([]);
  const [dragOverSlot, setDragOverSlot] = useState<{ side: SideName; slot: 0 | 1 } | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [uploadedAssets, setUploadedAssets] = useState<GalleryAsset[]>(() => loadGallery());
  const dragStateRef = useRef<{
    kind: 'image' | 'text';
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    elementId?: string;
  } | null>(null);

  const template = useMemo(
    () => templates.find((item) => item.id === project.templateId) ?? defaultTemplate,
    [project.templateId]
  );

  const activeSideData = activeSide === 'front' ? project.frontSide : project.backSide;
  const activeSideImages = (activeSideData.images ??
    [activeSideData.image ?? null, null]) as [CardImage | null, CardImage | null];
  const activeImage = activeSideImages[activeCardSlot] ?? activeSideData.image ?? null;
  const activeSelectedElement = activeSideData.elements.find((item) => item.id === selectedElementId) ?? null;


  const replaceSideImageAtSlot = (
    current: CardProject,
    side: SideName,
    slot: 0 | 1,
    src: string
  ) => {
    const sideKey = side === 'front' ? 'frontSide' : 'backSide';
    const targetSide = current[sideKey];
    const images = (targetSide.images ?? [targetSide.image ?? null, null]) as [CardImage | null, CardImage | null];
    const nextImage = createCardImage(src);
    const nextImages: [CardImage | null, CardImage | null] = [...images] as [CardImage | null, CardImage | null];
    nextImages[slot] = nextImage;

    return {
      ...current,
      updatedAt: new Date().toISOString(),
      [sideKey]: {
        ...targetSide,
        image: nextImage,
        images: nextImages,
      },
    };
  };

  const commitProject = (updater: (current: CardProject) => CardProject, recordHistory = true) => {
    setProject((current) => {
      const next = updater(current);
      if (recordHistory) {
        setUndoStack((history) => [...history.slice(-9), current]);
        setRedoStack([]);
      }
      return next;
    });
  };

  const updateActiveSideImage = (src: string) => {
    commitProject((current) => replaceSideImageAtSlot(current, activeSide, activeCardSlot, src));
  };

  const placeImageIntoSlot = (src: string, slot: 0 | 1) => {
    commitProject((current) => replaceSideImageAtSlot(current, activeSide, slot, src));
    setActiveCardSlot(slot);
    setStatusMessage(`${activeSide === 'front' ? '表面' : '裏面'}のカード${slot + 1}に画像を配置しました`);
  };

  const updateProject = (patch: Partial<CardProject>) => {
    commitProject((current) => ({
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  const updateActiveImage = (
    patch: Partial<NonNullable<CardProject['frontSide']['image']>>,
    recordHistory = true
  ) => {
    commitProject((current) => {
      const sideKey = activeSide === 'front' ? 'frontSide' : 'backSide';
      const side = current[sideKey];
      const images = (side.images ?? [side.image ?? null, null]) as [CardImage | null, CardImage | null];
      const currentImage = images[activeCardSlot];
      if (!currentImage) return current;
      const nextImage = {
        ...currentImage,
        ...patch,
      };
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        [sideKey]: {
          ...side,
          image: nextImage,
          images: [activeCardSlot === 0 ? nextImage : images[0], activeCardSlot === 1 ? nextImage : images[1]],
        },
      };
    }, recordHistory);
  };

  useEffect(() => {
    const records = loadSavedProjects();
    setSavedProjects(records);
    // 下書きがない場合のみ保存済みリストの先頭を読み込んだことを通知
    // (実際の読み込みは loadInitialProject で済んでいる)
    if (!loadDraftProject() && records[0]) {
      setStatusMessage(`保存済みプロジェクト「${records[0].name}」を読み込みました`);
    }
  }, []);

  useEffect(() => {
    persistDraftProject(project);
  }, [project]);

  useEffect(() => {
    persistGallery(uploadedAssets);
  }, [uploadedAssets]);

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isMac = navigator.platform.toLowerCase().includes('mac');
      const undoShortcut = (isMac ? event.metaKey : event.ctrlKey) && !event.shiftKey && key === 'z';
      const redoShortcut =
        ((isMac ? event.metaKey : event.ctrlKey) && event.shiftKey && key === 'z') ||
        (!isMac && event.ctrlKey && key === 'y');

      if (undoShortcut) {
        event.preventDefault();
        undo();
      }

      if (redoShortcut) {
        event.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', handleKeyboard);
    return () => window.removeEventListener('keydown', handleKeyboard);
  }, [project, undoStack, redoStack]);

  const syncProjectList = (nextProject: CardProject) => {
    setSavedProjects((current) => upsertSavedProject(current, nextProject));
    setStatusMessage(`「${nextProject.name}」を保存しました`);
  };

  const handleSaveProject = () => {
    syncProjectList(project);
  };

  const handleLoadProject = (projectId: string) => {
    const record = savedProjects.find((item) => item.id === projectId);
    if (!record) return;

    setSavedProjects((current) => upsertSavedProject(current, project));

    setProject(record.project);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedElementId(null);
    setStatusMessage(`「${record.name}」を読み込みました`);
  };

  const handleDeleteProject = (projectId: string) => {
    setSavedProjects((current) => deleteSavedProject(current, projectId));
    setStatusMessage('保存済みプロジェクトを削除しました');
  };

  const handleImageUpload = (file: File) => {
    const id = crypto.randomUUID();
    const name = file.name.replace(/\.[^.]+$/, '');
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target?.result as string;
      setUploadedAssets((prev) => [...prev, { id, name, src }]);
      setStatusMessage(`「${name}」をギャラリーに追加しました`);
    };
    reader.readAsDataURL(file);
  };

  const handleSampleDragStart = (src: string, event: ReactDragEvent<HTMLElement>) => {
    dragImageSrcRef.current = src;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('text/plain', src);
  };

  const handleImageDrop = (side: SideName, slot: 0 | 1, event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    const src = event.dataTransfer.getData('text/plain') || dragImageSrcRef.current;
    if (!src) return;
    commitProject((current) => replaceSideImageAtSlot(current, side, slot, src));
    setActiveSide(side);
    setActiveCardSlot(slot);
    setStatusMessage(`${side === 'front' ? '表面' : '裏面'}のカード${slot + 1}に画像を配置しました`);
  };

  const handlePdfExport = async (layout: PrintLayout) => {
    setStatusMessage('PDFを生成しています...');
    try {
      const blob = await exportCardPdf(project, template, layout);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${(project.name || 'card-project').replace(/[\\/:*?"<>|]+/g, '_')}-${layout}.pdf`;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusMessage('PDFをダウンロードしました');
    } catch (error) {
      console.error(error);
      setStatusMessage('PDF生成に失敗しました');
    }
  };

  const handleTemplateSelect = (templateId: CardProject['templateId']) => {
    updateProject({ templateId });
  };

  const handleOffsetChange = (axis: 'printOffsetX' | 'printOffsetY', value: number) => {
    updateProject({ [axis]: value } as Partial<CardProject>);
  };

  const toggleActiveSideFlag = (key: 'showBleed' | 'showCropMarks') => {
    commitProject((current) => {
      const sideKey = activeSide === 'front' ? 'frontSide' : 'backSide';
      const side = current[sideKey];
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        [sideKey]: {
          ...side,
          [key]: !side[key],
        },
      };
    });
  };

  const updateActiveElement = (
    elementId: string,
    patch: Partial<CardElement>,
    recordHistory = true
  ) => {
    commitProject((current) => {
      const sideKey = activeSide === 'front' ? 'frontSide' : 'backSide';
      const side = current[sideKey];
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        [sideKey]: {
          ...side,
          elements: side.elements.map((element) =>
          element.id === elementId ? { ...element, ...patch } as CardElement : element
          ),
        },
      };
    }, recordHistory);
  };

  const deleteAllElements = () => {
    commitProject((current) => {
      const sideKey = activeSide === 'front' ? 'frontSide' : 'backSide';
      const side = current[sideKey];
      return { ...current, updatedAt: new Date().toISOString(), [sideKey]: { ...side, elements: [] } };
    });
    setSelectedElementId(null);
    setStatusMessage('全テキストを削除しました');
  };

  const deleteActiveElement = () => {
    if (!selectedElementId) return;
    commitProject((current) => {
      const sideKey = activeSide === 'front' ? 'frontSide' : 'backSide';
      const side = current[sideKey];
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        [sideKey]: { ...side, elements: side.elements.filter((el) => el.id !== selectedElementId) },
      };
    });
    setSelectedElementId(null);
    setStatusMessage('テキストを削除しました');
  };

  const addTextElement = () => {
    const element = createTextElement();
    commitProject((current) => {
      const sideKey = activeSide === 'front' ? 'frontSide' : 'backSide';
      const side = current[sideKey];
      return {
        ...current,
        updatedAt: new Date().toISOString(),
        [sideKey]: {
          ...side,
          elements: [...side.elements, element],
        },
      };
    });
    setSelectedElementId(element.id);
    setStatusMessage('テキストを追加しました');
  };

  const undo = () => {
    setUndoStack((history) => {
      if (history.length === 0) return history;
      const previous = history[history.length - 1];
      setRedoStack((current) => [project, ...current]);
      setProject(previous);
      setSelectedElementId(null);
      setStatusMessage('元に戻しました');
      return history.slice(0, -1);
    });
  };

  const redo = () => {
    setRedoStack((history) => {
      if (history.length === 0) return history;
      const next = history[0];
      setUndoStack((current) => [...current, project]);
      setProject(next);
      setSelectedElementId(null);
      setStatusMessage('やり直しました');
      return history.slice(1);
    });
  };

  const beginImageDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeImage || !imageViewportRef.current) return;
    event.preventDefault();
    setUndoStack((history) => [...history, project]);
    setRedoStack([]);
    dragStateRef.current = {
      kind: 'image',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: activeImage.offsetX,
      startOffsetY: activeImage.offsetY,
    };
    imageViewportRef.current.setPointerCapture(event.pointerId);
  };

  const beginTextDrag = (elementId: string, event: ReactPointerEvent<HTMLButtonElement>) => {
    const element = activeSideData.elements.find((item) => item.id === elementId);
    if (!element || element.kind !== 'text') return;
    event.preventDefault();
    event.stopPropagation();
    setSelectedElementId(elementId);
    setUndoStack((history) => [...history, project]);
    setRedoStack([]);
    dragStateRef.current = {
      kind: 'text',
      elementId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: element.x,
      startOffsetY: element.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  useEffect(() => {
    const viewport = imageViewportRef.current;
    if (!viewport) return;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setViewportSize({
        width: Math.max(1, width),
        height: Math.max(1, height),
      });
    });

    resizeObserver.observe(viewport);

    return () => resizeObserver.disconnect();
  }, [canvasMode, activeCardSlot, activeSide]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      const viewport = imageViewportRef.current;
      if (!dragState || !viewport || dragState.pointerId !== event.pointerId) return;

      const rect = viewport.getBoundingClientRect();
      const deltaX = ((event.clientX - dragState.startX) / rect.width) * 100;
      const deltaY = ((event.clientY - dragState.startY) / rect.height) * 100;

      if (dragState.kind === 'image') {
        updateActiveImage(
          {
            offsetX: dragState.startOffsetX + deltaX,
            offsetY: dragState.startOffsetY + deltaY,
          },
          false
        );
      }

      if (dragState.kind === 'text' && dragState.elementId) {
        updateActiveElement(
          dragState.elementId,
          {
            x: dragState.startOffsetX + deltaX,
            y: dragState.startOffsetY + deltaY,
          },
          false
        );
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      const dragState = dragStateRef.current;
      const viewport = imageViewportRef.current;
      if (!dragState || !viewport || dragState.pointerId !== event.pointerId) return;
      dragStateRef.current = null;
      if (viewport.hasPointerCapture(event.pointerId)) {
        viewport.releasePointerCapture(event.pointerId);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [activeImage, activeSide, activeCardSlot]);

  const handleImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    updateActiveImage({
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }, false);
  };

  const activeCardImage = activeImage
    ? {
        ...activeImage,
        naturalWidth: activeImage.naturalWidth ?? 1,
        naturalHeight: activeImage.naturalHeight ?? 1,
      }
    : null;

  const activeImageFitMode = activeCardImage?.fitMode ?? 'cover';

  const renderSidePreview = (slot: 0 | 1) => {
    const side = activeSide;
    const sideData = side === 'front' ? project.frontSide : project.backSide;
    const sideImages = (sideData.images ?? [sideData.image ?? null, null]) as [CardImage | null, CardImage | null];
    const sideImage = sideImages[slot]
      ? {
          ...sideImages[slot]!,
          naturalWidth: sideImages[slot]!.naturalWidth ?? 1,
          naturalHeight: sideImages[slot]!.naturalHeight ?? 1,
        }
      : null;
    const sideImageFitMode = sideImage?.fitMode ?? 'cover';
    const sideCoverScale =
      sideImage && viewportSize.width && viewportSize.height
        ? Math.max(viewportSize.width / sideImage.naturalWidth, viewportSize.height / sideImage.naturalHeight)
        : 1;
    const isActive = slot === activeCardSlot;

    const isDragTarget = dragOverSlot?.side === side && dragOverSlot?.slot === slot;

    return (
      <div
        className={[
          canvasMode === 'dual' ? 'canvas-preview-card' : 'canvas-preview-card single',
          isDragTarget ? 'drag-over' : '',
        ].join(' ')}
        onClick={() => setActiveCardSlot(slot)}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          if (!isDragTarget) setDragOverSlot({ side, slot });
        }}
        onDragEnter={(event) => {
          event.preventDefault();
          setDragOverSlot({ side, slot });
        }}
        onDragLeave={(event) => {
          // currentTarget を外れたときだけ解除
          if (!event.currentTarget.contains(event.relatedTarget as Node)) {
            setDragOverSlot(null);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragOverSlot(null);
          handleImageDrop(side, slot, event);
        }}
      >
        <div className="canvas-label">
          <span>{side === 'front' ? 'Front Side' : 'Back Side'} / カード{slot + 1}</span>
          <span>{isActive ? '編集中' : 'クリックで編集対象に切替'}</span>
        </div>

        <div
          className="artboard preview-artboard"
          style={
            {
              ['--card-radius' as string]: `${template.cornerRadiusMm}mm`,
              ['--card-width' as string]: `${template.widthMm}%`,
              ['--card-height' as string]: `${(template.heightMm / 148) * 100}%`,
              ['--layout-shift-y' as string]: '-4%',
              ['--bleed-x' as string]: `${template.bleedMm}%`,
              ['--bleed-y' as string]: `${(template.bleedMm / 148) * 100}%`,
              ['--safe-x' as string]: `${template.safeAreaMm}%`,
              ['--safe-y' as string]: `${(template.safeAreaMm / 148) * 100}%`,
            } as CSSProperties
          }
        >
          {sideData.showBleed && <div className="artboard-bleed" />}
          <div className="artboard-safe" />
          <div className="artboard-card">
            {sideImage ? (
              <div
                ref={isActive ? imageViewportRef : undefined}
                className="card-image-viewport"
                onPointerDown={isActive ? beginImageDrag : undefined}
              >
                {isActive && canvasMode === 'single' ? (
                  // シングル編集モード：JS計算による精密な位置調整（cover）
                  <img
                    className={sideImageFitMode === 'stretch' ? 'card-image card-image-stretch' : 'card-image'}
                    src={sideImage.src}
                    alt={`${side === 'front' ? '表面' : '裏面'}プレビュー`}
                    onLoad={handleImageLoad}
                    style={{
                      width: sideImageFitMode === 'stretch' ? '100%' : `${sideImage.naturalWidth * sideCoverScale}px`,
                      height: sideImageFitMode === 'stretch' ? '100%' : `${sideImage.naturalHeight * sideCoverScale}px`,
                      objectFit: sideImageFitMode === 'stretch' ? 'fill' : 'cover',
                      transform: `translate(calc(-50% + ${sideImage.offsetX}%), calc(-50% + ${sideImage.offsetY}%)) scale(${sideImage.zoom})`,
                    }}
                    draggable={false}
                  />
                ) : (
                  // デュアルモード / 非アクティブ：CSS objectFit＋transform で表示
                  <img
                    className="card-image-css"
                    src={sideImage.src}
                    alt={`${side === 'front' ? '表面' : '裏面'}プレビュー`}
                    style={{
                      objectFit: sideImageFitMode === 'stretch' ? 'fill' : 'cover',
                      transform: `scale(${sideImage.zoom}) translate(${sideImage.offsetX}%, ${sideImage.offsetY}%)`,
                    }}
                    draggable={false}
                  />
                )}
                {isActive && <div className="drag-hint">ドラッグで位置調整</div>}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-state-icon">🖼</div>
                <h3>カード{slot + 1} — 画像なし</h3>
                <p>左の「サンプル画像」から<br />「カード{slot + 1}へ入れる」を押してください</p>
              </div>
            )}
            {sideData.elements.map((element) =>
              element.kind === 'text' ? (
                <button
                  key={element.id}
                  type="button"
                  className={selectedElementId === element.id && isActive ? 'card-text-item selected' : 'card-text-item'}
                  style={{
                    left: `${element.x}%`,
                    top: `${element.y}%`,
                    width: `${element.width}%`,
                    height: `${element.height}%`,
                    fontFamily: element.fontFamily,
                    fontSize: `${element.fontSize}px`,
                    color: element.color,
                    opacity: element.opacity,
                    transform: `translate(-50%, -50%) rotate(${element.rotation}deg)`,
                    textAlign: element.align,
                    pointerEvents: canvasMode === 'dual' ? 'none' : 'auto',
                  }}
                  onPointerDown={canvasMode === 'single' && isActive ? (event) => beginTextDrag(element.id, event) : undefined}
                  onClick={
                    canvasMode === 'single' && isActive
                      ? (event) => {
                          event.stopPropagation();
                          setSelectedElementId(element.id);
                        }
                      : undefined
                  }
                >
                  {element.text}
                </button>
              ) : null
            )}
          </div>
          {sideData.showCropMarks && (
            <>
              <div className="crop crop-tl" />
              <div className="crop crop-tr" />
              <div className="crop crop-bl" />
              <div className="crop crop-br" />
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Card Atelier</p>
          <h1>自作カード作成アプリ</h1>
        </div>
        <div className="topbar-meta">
          <span>{project.name}</span>
          <span>{template.name} / {template.widthMm}×{template.heightMm}mm</span>
          <button
            type="button"
            className="primary-button"
            onClick={() => void handlePdfExport(printLayout)}
          >
            PDFを生成
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setShowHelp((v) => !v)}
          >
            {showHelp ? '✕ 閉じる' : '？ 使い方'}
          </button>
        </div>
      </header>

      {showHelp && (
        <div className="help-panel">
          <div className="help-panel-inner">

            <div className="help-section">
              <h2>📋 基本の使い方（手順）</h2>
              <ol className="help-steps-list">
                <li><strong>テンプレート選択</strong>（左パネル）― カードサイズを「レギュラー 63×88mm」または「スモール 59×86mm」から選ぶ</li>
                <li><strong>画像を用意する</strong>（左パネル「サンプル画像」）― サンプルを使うか「画像をアップロード」で自分の画像を追加する</li>
                <li><strong>カードに画像を入れる</strong>― 画像の「カード1へ入れる」「カード2へ入れる」ボタンを押す。またはサムネイルをカードへドラッグ＆ドロップ</li>
                <li><strong>表面・裏面を切り替えて設定</strong>（中央ツールバー「表面／裏面」）― 同じ手順で裏面にも画像を入れる</li>
                <li><strong>画像の見え方を調整</strong>（右パネル「要素プロパティ」）― フィット方式・ズーム・位置を調整。「1枚表示」にするとドラッグで位置調整も可能</li>
                <li><strong>テキストを追加</strong>（右パネル「テキストを追加」）― カードに文字を置ける。クリックで選択し、内容・サイズ・色を変更</li>
                <li><strong>PDFを生成・印刷</strong>（右パネル「PDF出力」）― 枚数を選んで「PDFを生成」、プリンターで両面印刷する</li>
              </ol>
            </div>

            <div className="help-cols">

              <div className="help-col">
                <h2>🗂 左パネル（サイドバー）</h2>

                <h3>テンプレート</h3>
                <dl className="help-dl">
                  <dt>レギュラー / スモール</dt>
                  <dd>カードのサイズを選択。レギュラーは63×88mm、スモールは59×86mm。切り替えるとカード枠が変わる</dd>
                </dl>

                <h3>プロジェクト名</h3>
                <dl className="help-dl">
                  <dt>テキスト入力欄</dt>
                  <dd>プロジェクトの名前を自由に入力できる</dd>
                </dl>

                <h3>サンプル画像</h3>
                <dl className="help-dl">
                  <dt>カード1へ入れる / カード2へ入れる</dt>
                  <dd>その画像を指定のカード枠にセットする。✓マークが付いているときはすでにセット済み</dd>
                  <dt>画像をアップロード</dt>
                  <dd>自分のJPG・PNG画像をアップロードしてサンプルに追加する</dd>
                  <dt>サムネイルのドラッグ</dt>
                  <dd>画像をつかんでカードにドロップしてもセットできる</dd>
                </dl>

                <h3>印刷補正</h3>
                <dl className="help-dl">
                  <dt>Xオフセット（横方向）</dt>
                  <dd>両面印刷でズレが出る場合に左右にずらして補正する（−10〜+10mm）</dd>
                  <dt>Yオフセット（縦方向）</dt>
                  <dd>同様に上下のズレを補正する（−10〜+10mm）</dd>
                </dl>

                <h3>プロジェクト</h3>
                <dl className="help-dl">
                  <dt>Undo / Redo</dt>
                  <dd>直前の操作を取り消す／やり直す</dd>
                  <dt>保存</dt>
                  <dd>現在の状態をブラウザに保存する（複数保存可能）</dd>
                  <dt>保存済みプロジェクト一覧</dt>
                  <dd>クリックで読み込み、× で削除</dd>
                </dl>
              </div>

              <div className="help-col">
                <h2>🖼 中央キャンバス（ツールバー）</h2>

                <dl className="help-dl">
                  <dt>表面 / 裏面</dt>
                  <dd>編集するカードの面を切り替える。それぞれ独立して画像・テキストを設定できる</dd>
                  <dt>塗り足し</dt>
                  <dd>カード周囲の印刷余白（3mm）の表示／非表示を切り替える</dd>
                  <dt>トンボ</dt>
                  <dd>切り取り位置を示すマークの表示／非表示を切り替える</dd>
                  <dt>1枚表示</dt>
                  <dd>カードを1枚ずつ表示。このモードでは画像をドラッグして位置を微調整できる</dd>
                  <dt>2つ並べて</dt>
                  <dd>カード1・カード2を並べて確認できる。2枚印刷時の仕上がりイメージに近い</dd>
                </dl>

                <h2 style={{marginTop: '20px'}}>⚙️ 右パネル（インスペクター）</h2>
                <h3>要素プロパティ</h3>
                <dl className="help-dl">
                  <dt>カード1 / カード2</dt>
                  <dd>調整するカードを選択する（2つ並べて表示中に有効）</dd>
                  <dt>通常フィット</dt>
                  <dd>画像の縦横比を保ちつつカード全体を覆うように表示。はみ出た部分はトリミングされる</dd>
                  <dt>引き伸ばしてフィット</dt>
                  <dd>画像をカードサイズいっぱいに引き伸ばす。縦横比が変わるが余白は出ない</dd>
                  <dt>ズーム</dt>
                  <dd>画像の拡大・縮小（0.7〜1.8倍）</dd>
                  <dt>左右位置 / 上下位置</dt>
                  <dd>画像の表示位置を調整する（通常フィット時のみ効果あり）</dd>
                  <dt>自動フィットに戻す</dt>
                  <dd>ズームと位置をリセットして初期状態に戻す</dd>
                  <dt>テキストを追加</dt>
                  <dd>カードにテキスト要素を追加する。追加後クリックで選択すると文字・サイズ・色を編集できる</dd>
                  <dt>選択解除</dt>
                  <dd>テキスト要素の選択を外す</dd>
                </dl>

                <h3>PDF出力</h3>
                <dl className="help-dl">
                  <dt>1枚印刷</dt>
                  <dd>A6縦（100×148mm）に1枚配置したPDFを生成。1回の両面印刷でカード1枚完成</dd>
                  <dt>2枚印刷</dt>
                  <dd>A6横（148×100mm）に2枚並べたPDFを生成。1回の両面印刷でカード2枚完成</dd>
                  <dt>PDFを生成</dt>
                  <dd>選択した設定でPDFファイルをダウンロードする</dd>
                </dl>
              </div>

            </div>
          </div>
        </div>
      )}

      <main className="workspace">
        <aside className="panel sidebar">
          <section className="panel-block">
            <h2>テンプレート</h2>
            <div className="template-list">
              {templates.map((item) => (
                <button
                  key={item.id}
                  className={item.id === project.templateId ? 'chip active' : 'chip'}
                  type="button"
                  onClick={() => handleTemplateSelect(item.id)}
                >
                  <strong>{item.name}</strong>
                  <span>{item.widthMm}×{item.heightMm}mm</span>
                </button>
              ))}
            </div>
          </section>

          <section className="panel-block">
            <h2>プロジェクト名</h2>
              <input
                className="text-input"
                type="text"
                value={project.name}
                onChange={(event) => updateProject({ name: event.target.value })}
              />
          </section>

          <section className="panel-block">
            <h2>画像ギャラリー</h2>
            <input
              ref={frontUploadRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                Array.from(event.target.files ?? []).forEach((file) => handleImageUpload(file));
                event.currentTarget.value = '';
              }}
            />
            {uploadedAssets.length === 0 && (
              <p className="muted">画像をアップロードするとここに表示されます。</p>
            )}
            <div className="asset-grid">
              {uploadedAssets.map((item) => {
                const slot0Image = activeSideImages[0];
                const slot1Image = activeSideImages[1];
                const usedInSlot0 = slot0Image?.src === item.src;
                const usedInSlot1 = slot1Image?.src === item.src;
                return (
                  <div
                    key={item.id}
                    className={usedInSlot0 || usedInSlot1 ? 'asset-card active' : 'asset-card'}
                  >
                    <button
                        type="button"
                        className="asset-delete-button"
                        title="削除"
                        onClick={() => setUploadedAssets((prev) => prev.filter((a) => a.id !== item.id))}
                      >
                        ×
                      </button>
                    <img
                      src={item.src}
                      alt={item.name}
                      draggable
                      onDragStart={(event) => handleSampleDragStart(item.src, event)}
                    />
                    <span className="asset-card-name">{item.name}</span>
                    <div className="asset-card-actions">
                      <button
                        type="button"
                        className={usedInSlot0 ? 'asset-insert-button in-use' : 'asset-insert-button'}
                        onClick={() => placeImageIntoSlot(item.src, 0)}
                      >
                        {usedInSlot0 ? '✓ カード1' : 'カード1へ入れる'}
                      </button>
                      <button
                        type="button"
                        className={usedInSlot1 ? 'asset-insert-button in-use' : 'asset-insert-button'}
                        onClick={() => placeImageIntoSlot(item.src, 1)}
                      >
                        {usedInSlot1 ? '✓ カード2' : 'カード2へ入れる'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => frontUploadRef.current?.click()}
            >
              画像をアップロード
            </button>
          </section>

          <section className="panel-block">
            <h2>印刷補正</h2>
            <div className="control-stack">
              <label>
                <span>Xオフセット</span>
                <div className="offset-row">
                  <input
                    type="range"
                    min="-10"
                    max="10"
                    step="0.01"
                    value={project.printOffsetX}
                    onChange={(event) => handleOffsetChange('printOffsetX', Number(event.target.value))}
                  />
                  <input
                    type="number"
                    className="offset-number"
                    min="-10"
                    max="10"
                    step="0.01"
                    value={project.printOffsetX}
                    onChange={(event) => handleOffsetChange('printOffsetX', Number(event.target.value))}
                  />
                  <span className="offset-unit">mm</span>
                </div>
              </label>
              <label>
                <span>Yオフセット</span>
                <div className="offset-row">
                  <input
                    type="range"
                    min="-10"
                    max="10"
                    step="0.01"
                    value={project.printOffsetY}
                    onChange={(event) => handleOffsetChange('printOffsetY', Number(event.target.value))}
                  />
                  <input
                    type="number"
                    className="offset-number"
                    min="-10"
                    max="10"
                    step="0.01"
                    value={project.printOffsetY}
                    onChange={(event) => handleOffsetChange('printOffsetY', Number(event.target.value))}
                  />
                  <span className="offset-unit">mm</span>
                </div>
              </label>
            </div>
          </section>

          <section className="panel-block">
            <h2>プロジェクト</h2>
            <div className="project-card">
              <p>保存済みデザインをブラウザに保持する領域</p>
              <div className="action-row">
                <button type="button" className="secondary-button" onClick={undo} disabled={undoStack.length === 0}>
                  Undo
                </button>
                <button type="button" className="secondary-button" onClick={redo} disabled={redoStack.length === 0}>
                  Redo
                </button>
              </div>
              <button type="button" className="secondary-button" onClick={handleSaveProject}>保存</button>
              <div className="saved-project-list">
                {savedProjects.length === 0 ? (
                  <p className="muted">まだ保存済みプロジェクトはありません。</p>
                ) : (
                  savedProjects.map((item) => (
                    <div key={item.id} className="saved-project-row">
                      <button type="button" className="saved-project-button" onClick={() => handleLoadProject(item.id)}>
                        <strong>{item.name}</strong>
                        <span>{new Date(item.updatedAt).toLocaleString('ja-JP')}</span>
                      </button>
                      <button type="button" className="icon-button" onClick={() => handleDeleteProject(item.id)}>×</button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </aside>

        <section className="canvas-area">
          <div className="canvas-toolbar">
            <div className="toggle-group">
              <button className={activeSide === 'front' ? 'toggle active' : 'toggle'} onClick={() => setActiveSide('front')} type="button">
                表面
              </button>
              <button className={activeSide === 'back' ? 'toggle active' : 'toggle'} onClick={() => setActiveSide('back')} type="button">
                裏面
              </button>
            </div>
            <div className="toggle-group">
              <button
                className={activeSideData.showBleed ? 'toggle active' : 'toggle'}
                type="button"
                onClick={() => toggleActiveSideFlag('showBleed')}
              >
                塗り足し
              </button>
              <button
                className={activeSideData.showCropMarks ? 'toggle active' : 'toggle'}
                type="button"
                onClick={() => toggleActiveSideFlag('showCropMarks')}
              >
                トンボ
              </button>
            </div>
            <div className="toggle-group">
              <button
                className={canvasMode === 'single' ? 'toggle active' : 'toggle'}
                type="button"
                onClick={() => setCanvasMode('single')}
              >
                1枚表示
              </button>
              <button
                className={canvasMode === 'dual' ? 'toggle active' : 'toggle'}
                type="button"
                onClick={() => setCanvasMode('dual')}
              >
                2つ並べて
              </button>
            </div>
          </div>

          <div className="canvas-frame">
            {canvasMode === 'single' ? (
              renderSidePreview(activeCardSlot)
            ) : (
              <div className="dual-canvas-grid">
                {renderSidePreview(0)}
                {renderSidePreview(1)}
              </div>
            )}
          </div>
        </section>

        <aside className="panel inspector">
          <section className="panel-block">
            <h2>要素プロパティ</h2>
            <p className="muted">
              画像はカードサイズに自動フィットし、ここで微調整できます。
            </p>
            {activeImage ? (
              <div className="control-stack">
                <div className="fit-mode-group" role="group" aria-label="画像フィット方式">
                  <button
                    type="button"
                    className={activeCardSlot === 0 ? 'fit-mode-button active' : 'fit-mode-button'}
                    onClick={() => setActiveCardSlot(0)}
                  >
                    カード1
                  </button>
                  <button
                    type="button"
                    className={activeCardSlot === 1 ? 'fit-mode-button active' : 'fit-mode-button'}
                    onClick={() => setActiveCardSlot(1)}
                  >
                    カード2
                  </button>
                </div>
                <div className="fit-mode-group" role="group" aria-label="画像フィット方式">
                  <button
                    type="button"
                    className={activeImageFitMode === 'cover' ? 'fit-mode-button active' : 'fit-mode-button'}
                    onClick={() => updateActiveImage({ fitMode: 'cover' })}
                  >
                    通常フィット
                  </button>
                  <button
                    type="button"
                    className={activeImageFitMode === 'stretch' ? 'fit-mode-button active' : 'fit-mode-button'}
                    onClick={() => updateActiveImage({ fitMode: 'stretch' })}
                  >
                    引き伸ばしてフィット
                  </button>
                </div>
                <label>
                  <span>ズーム</span>
                  <input
                    type="range"
                    min="0.3"
                    max="2.0"
                    step="0.01"
                    value={activeImage.zoom}
                    onChange={(event) => updateActiveImage({ zoom: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>左右位置</span>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    step="0.1"
                    value={activeImage.offsetX}
                    onChange={(event) => updateActiveImage({ offsetX: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>上下位置</span>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    step="0.1"
                    value={activeImage.offsetY}
                    onChange={(event) => updateActiveImage({ offsetY: Number(event.target.value) })}
                  />
                </label>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    updateActiveImage({
                      zoom: 1,
                      offsetX: 0,
                      offsetY: 0,
                    })
                  }
                >
                  自動フィットに戻す
                </button>
              </div>
            ) : (
              <div className="property-grid">
                <label><span>X</span><input type="number" defaultValue={0} /></label>
                <label><span>Y</span><input type="number" defaultValue={0} /></label>
                <label><span>W</span><input type="number" defaultValue={63} /></label>
                <label><span>H</span><input type="number" defaultValue={88} /></label>
              </div>
            )}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" className="secondary-button" onClick={addTextElement}>
                テキストを追加
              </button>
              {activeSideData.elements.length > 0 && (
                <button
                  type="button"
                  className="secondary-button"
                  style={{ color: '#c0392b', borderColor: '#c0392b' }}
                  onClick={deleteAllElements}
                >
                  全削除
                </button>
              )}
            </div>
            {activeSelectedElement?.kind === 'text' && (
              <div className="control-stack">
                <label>
                  <span>文字内容</span>
                  <input
                    className="text-input"
                    type="text"
                    value={activeSelectedElement.text}
                    onChange={(event) =>
                      updateActiveElement(activeSelectedElement.id, { text: event.target.value })
                    }
                  />
                </label>
                <label>
                  <span>文字サイズ</span>
                  <input
                    type="range"
                    min="10"
                    max="42"
                    step="1"
                    value={activeSelectedElement.fontSize}
                    onChange={(event) =>
                      updateActiveElement(activeSelectedElement.id, { fontSize: Number(event.target.value) })
                    }
                  />
                </label>
                <label>
                  <span>文字色</span>
                  <input
                    type="color"
                    value={activeSelectedElement.color}
                    onChange={(event) =>
                      updateActiveElement(activeSelectedElement.id, { color: event.target.value })
                    }
                  />
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setSelectedElementId(null)}
                  >
                    選択解除
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ color: '#c0392b', borderColor: '#c0392b' }}
                    onClick={deleteActiveElement}
                  >
                    削除
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="panel-block guide-block">
            <h2>📖 使い方・印刷ガイド</h2>

            <h3>推奨画像サイズ</h3>
            <p className="muted">カードサイズ（レギュラー）は <strong>63 × 88 mm</strong>、縦横比は約 <strong>1 : 1.40</strong> です。</p>
            <div className="guide-table">
              <div className="guide-row guide-row-header">
                <span>用途</span><span>推奨サイズ（px）</span><span>比率</span>
              </div>
              <div className="guide-row">
                <span>標準（150 dpi）</span><span>373 × 520</span><span>1 : 1.40</span>
              </div>
              <div className="guide-row">
                <span>高画質（300 dpi）</span><span>745 × 1040</span><span>1 : 1.40</span>
              </div>
              <div className="guide-row">
                <span>最高画質（350 dpi）</span><span>870 × 1213</span><span>1 : 1.40</span>
              </div>
            </div>
            <p className="muted guide-note">※ 比率が異なる場合は「引き伸ばしフィット」でカード全体に合わせるか、「通常フィット」でトリミングできます。</p>

            <h3>印刷用紙サイズ</h3>
            <div className="guide-table">
              <div className="guide-row guide-row-header">
                <span>モード</span><span>用紙サイズ</span><span>向き</span>
              </div>
              <div className="guide-row">
                <span>1枚印刷</span><span>100 × 148 mm（A6）</span><span>縦</span>
              </div>
              <div className="guide-row">
                <span>2枚印刷</span><span>148 × 100 mm（A6横）</span><span>横</span>
              </div>
            </div>
            <p className="muted guide-note">※ プリンター設定で「用紙サイズ: はがき」または「A6」、「フチなし印刷」を選択してください。</p>

            <h3>両面印刷の手順</h3>
            <ol className="guide-steps">
              <li>「2枚印刷」を選択して「PDFを生成」</li>
              <li>PDF を開き、1ページ目（表面）を印刷</li>
              <li>印刷した用紙を裏返してセット</li>
              <li>2ページ目（裏面）を印刷</li>
              <li>カードを切り取る（カットラインに沿って）</li>
            </ol>
            <p className="muted guide-note">※ 裏返し方向はプリンター機種によって異なります。試し印刷で確認してください。</p>
          </section>

          <section className="panel-block">
            <h2>PDF出力</h2>
            <p className="muted">
              はがきサイズに最適化した両面印刷用PDFを生成します。2枚印刷なら1回の両面印刷で2枚作れます。
            </p>
            <div className="fit-mode-group">
              <button
                type="button"
                className={printLayout === 'single' ? 'fit-mode-button active' : 'fit-mode-button'}
                onClick={() => setPrintLayout('single')}
              >
                1枚印刷
              </button>
              <button
                type="button"
                className={printLayout === 'double' ? 'fit-mode-button active' : 'fit-mode-button'}
                onClick={() => setPrintLayout('double')}
              >
                2枚印刷
              </button>
            </div>
            <button className="primary-button" type="button" onClick={() => void handlePdfExport(printLayout)}>
              PDFを生成
            </button>
          </section>
        </aside>
      </main>

      <footer className="bottombar">
        <div>
          <strong>開発フェーズ</strong>
          <span>編集基盤 → 印刷補正 → PDF出力 → 保存機能</span>
        </div>
        <div className="status-pill">{statusMessage}</div>
      </footer>
    </div>
  );
}

export default App;
