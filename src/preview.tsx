import { type CSSProperties, useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import { defaultTemplate, templates } from './data/templates';
import { createProject } from './lib/project';
import { loadDraftProject } from './lib/storage';
import type { CardProject } from './types';

const project: CardProject = loadDraftProject() ?? createProject();

function PreviewCard() {
  const template = useMemo(
    () => templates.find((item) => item.id === project.templateId) ?? defaultTemplate,
    []
  );

  const renderSide = (side: CardProject['frontSide'], title: string) => {
    const image = side.image
      ? {
          ...side.image,
          naturalWidth: side.image.naturalWidth ?? 1,
          naturalHeight: side.image.naturalHeight ?? 1,
        }
      : null;
    const cardW = template.widthMm;
    const cardH = template.heightMm;
    const fitScale = image ? Math.max(cardW / image.naturalWidth, cardH / image.naturalHeight) : 1;
    const fitMode = image?.fitMode ?? 'cover';

    return (
      <section className="preview-panel">
        <div className="preview-panel-head">
          <div>
            <p className="eyebrow">{title}</p>
            <h2>{template.name}</h2>
          </div>
          <span className="preview-badge">
            {template.widthMm}×{template.heightMm}mm
          </span>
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
          {side.showBleed && <div className="artboard-bleed" />}
          <div className="artboard-safe" />
          <div className="artboard-card">
            {image ? (
              <img
                className={fitMode === 'stretch' ? 'card-image preview-image card-image-stretch' : 'card-image preview-image'}
                src={image.src}
                alt={`${title}プレビュー`}
                style={{
                  width: fitMode === 'stretch' ? '100%' : `${image.naturalWidth * fitScale}px`,
                  height: fitMode === 'stretch' ? '100%' : `${image.naturalHeight * fitScale}px`,
                  objectFit: fitMode === 'stretch' ? 'fill' : 'cover',
                  transform: `translate(calc(-50% + ${image.offsetX}%), calc(-50% + ${image.offsetY}%)) scale(${image.zoom})`,
                }}
                draggable={false}
              />
            ) : null}

            {side.elements.map((element) =>
              element.kind === 'text' ? (
                <div
                  key={element.id}
                  className="card-text-item preview-text"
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
                  }}
                >
                  {element.text}
                </div>
              ) : null
            )}
          </div>

          {side.showCropMarks && (
            <>
              <div className="crop crop-tl" />
              <div className="crop crop-tr" />
              <div className="crop crop-bl" />
              <div className="crop crop-br" />
            </>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="preview-shell">
      <header className="preview-topbar">
        <div>
          <p className="eyebrow">Card Atelier Preview</p>
          <h1>{project.name}</h1>
        </div>
        <div className="preview-actions">
          <button className="secondary-button" type="button" onClick={() => window.close()}>
            閉じる
          </button>
          <button className="primary-button" type="button" onClick={() => window.print()}>
            印刷
          </button>
        </div>
      </header>

      <main className="preview-grid">
        {renderSide(project.frontSide, 'Front')}
        {renderSide(project.backSide, 'Back')}
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<PreviewCard />);
