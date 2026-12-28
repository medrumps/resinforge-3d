import React, { useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Download, HelpCircle, ImagePlus, Sliders, Sparkles, X } from 'lucide-react';

interface TutorialModalProps {
  open: boolean;
  onClose: () => void;
  onTryDemo: () => void;
}

const STEPS = [
  {
    icon: ImagePlus,
    badge: 'Passo 1 de 4',
    title: 'Escolha qualquer imagem do seu PC',
    description:
      'Clique na área "1. Imagem de Entrada" à esquerda (ou arraste uma foto/desenho direto pra lá). Imagens com fundo limpo (branco ou transparente) dão o recorte mais perfeito!',
    tip: 'Quer testar agora sem procurar imagem? Clique em "Testar Demo" que o programa cria um brasão de exemplo na hora.',
  },
  {
    icon: Sparkles,
    badge: 'Passo 2 de 4',
    title: 'Estátua 360° Real ou Relevo Instantâneo',
    description:
      'Na aba "Estátua 360°", a IA local (Hunyuan3D-2-mini ou TripoSR) cria o modelo inteiro em 360° com frente, costas e volume real direto na sua placa de vídeo! Na aba "Relevo / Placa", gera medalhões e litofanias em segundos.',
    tip: 'O instalador já detectou sua placa de vídeo automaticamente (inclusive GTX 1060 ou CPU) e escolheu o motor seguro pra não travar seu PC.',
  },
  {
    icon: Sliders,
    badge: 'Passo 3 de 4',
    title: 'Ajuste o relevo e o tamanho ao vivo',
    description:
      'Escolha o estilo (Escultura 3D, Alto-Relevo/Medalhão, Litofania ou Colorido) e mexa nos controles de Altura (mm), Profundidade e Suavização. Você pode girar o modelo 3D no centro usando o mouse!',
    tip: 'Botão esquerdo do mouse gira • Roda do mouse dá zoom • Botão direito move a câmera.',
  },
  {
    icon: Download,
    badge: 'Passo 4 de 4',
    title: 'Baixe pronto para imprimir em 3D',
    description:
      'Gostou do resultado? Clique no botão verde "STL (Resina)" lá no topo direito. O arquivo já sai em milímetros reais e com a malha fechada (watertight), pronto pra jogar no Lychee, ChituBox ou fatiador FDM.',
    tip: 'Você também pode salvar em OBJ ou GLB se quiser abrir no Blender ou ZBrush.',
  },
];

export const TutorialModal: React.FC<TutorialModalProps> = ({ open, onClose, onTryDemo }) => {
  const [step, setStep] = useState(0);
  if (!open) return null;

  const current = STEPS[step];
  const Icon = current.icon;
  const isLast = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-2 text-emerald-400">
            <HelpCircle className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Guia Rápido — ResinForge 3D</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                {current.badge}
              </span>
              <h2 className="text-base font-bold text-white">{current.title}</h2>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed mb-4">{current.description}</p>

          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 text-xs text-emerald-200 leading-relaxed">
            <strong>Dica:</strong> {current.tip}
          </div>

          {/* Step dots */}
          <div className="flex items-center justify-center gap-2 mt-5">
            {STEPS.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setStep(idx)}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === step ? 'w-7 bg-emerald-400' : 'w-2 bg-slate-700 hover:bg-slate-600'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-800 bg-slate-950/60">
          <button
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Anterior
          </button>

          <div className="flex items-center gap-2">
            {isLast ? (
              <>
                <button
                  onClick={() => {
                    onClose();
                    onTryDemo();
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 transition cursor-pointer"
                >
                  Testar Demo Agora
                </button>
                <button
                  onClick={onClose}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Começar a Usar
                </button>
              </>
            ) : (
              <button
                onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                className="flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer"
              >
                Próximo
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
