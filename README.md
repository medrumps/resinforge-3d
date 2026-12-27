# ResinForge 3D — Gerador 3D Local no Navegador (WebGPU / WebAssembly)

Aplicação web **100% client-side** (hospedada no GitHub Pages) que transforma imagens 2D em modelos 3D fechados (*watertight*) prontos para impressão em resina/FDM ou visualização PBR — rodando inteiramente na placa de vídeo ou CPU do próprio usuário, sem servidores externos.

## Recursos Principais
- **Diagnóstico Automático de Hardware**: detecta WebGPU, suporte a `fp16`, GPU, threads da CPU e RAM ao abrir a página, calibrando automaticamente a resolução segura para não sobrecarregar máquinas mais simples.
- **IA Neural no Navegador (`Depth Anything V2 Small`)**: executa via `@huggingface/transformers` (ONNX Runtime Web) em um Web Worker dedicado, com **fallback automático WebGPU → WebAssembly (CPU)** e cache local no navegador.
- **4 Modos de Geração 3D**:
  1. **Escultura 3D Dupla-Face** (volume frontal + costas suavizadas e seladas)
  2. **Alto-Relevo / Medalhão** (silhueta, redondo ou placa com base sólida)
  3. **Litofania 3D** (espessura calibrada em mm para impressão retroiluminada)
  4. **Relevo Colorido PBR** (com cores dos vértices para `.glb`)
- **Viewport 3D em Three.js** com iluminação de estúdio, preview em **Resina Cinza 8K**, **Colorido** e **Wireframe**.
- **Exportação 1-Clique**: `.STL` (pronto para fatiadores em mm), `.OBJ` e `.GLB`.

## Desenvolvimento Local
```bash
npm install
npm run dev
```

## Build de Produção
```bash
npm run build
```
