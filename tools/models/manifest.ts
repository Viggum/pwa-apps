/**
 * Locked model and language data files for M1, M2 and the V7 memory probe (M3,
 * Florence-2-base-ft int8). TS-01: fixed versions with a checksum. Downloaded into
 * models/ (not in version control) by `npm run models`.
 * Sources are the publishers' own repositories, pinned to a commit.
 */
import type { ExpectedFile } from '../../shared/receipt-core/engines/model-integrity.ts';
export interface ModelFile {
  /** Path under models/. */
  path: string;
  url: string;
  sha256: string;
  bytes: number;
  license: string;
}

const PADDLE_DET = 'https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d';
const PADDLE_REC = 'https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx/resolve/89d3a50e2c27e2e7cceeab0e944c25c807d5db4f';
/** onnx-community/Florence-2-base-ft (MIT), the same revision as receipt-lab/src/vlm/manifest.ts. */
export const FLORENCE2_REVISION = 'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f';
const FLORENCE2 = `https://huggingface.co/onnx-community/Florence-2-base-ft/resolve/${FLORENCE2_REVISION}`;
const TESSDATA_FAST = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd';

export const MODEL_FILES: readonly ModelFile[] = [
  {
    path: 'paddleocr/PP-OCRv5_mobile_det.onnx',
    url: `${PADDLE_DET}/inference.onnx`,
    sha256: 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d',
    bytes: 4_826_518,
    license: 'Apache-2.0',
  },
  {
    path: 'paddleocr/latin_PP-OCRv5_mobile_rec.onnx',
    url: `${PADDLE_REC}/inference.onnx`,
    sha256: '7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498',
    bytes: 8_042_023,
    license: 'Apache-2.0',
  },
  {
    // Character list of the recognition model (PostProcess.character_dict).
    path: 'paddleocr/latin_PP-OCRv5_mobile_rec.yml',
    url: `${PADDLE_REC}/inference.yml`,
    sha256: '0bbe984570f597af3638e50bdf2e8276f3ab26a61966096538b3b0d1849f5c84',
    bytes: 6_817,
    license: 'Apache-2.0',
  },
  {
    path: 'tessdata_fast/fin.traineddata',
    url: `${TESSDATA_FAST}/fin.traineddata`,
    sha256: '61a04cd62b507c3d9ae0e1cda399e6715ebf49dea9df47897c8acdcd3bd3e13c',
    bytes: 7_865_732,
    license: 'Apache-2.0',
  },
  {
    path: 'tessdata_fast/eng.traineddata',
    url: `${TESSDATA_FAST}/eng.traineddata`,
    sha256: '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2',
    bytes: 4_113_088,
    license: 'Apache-2.0',
  },
  {
    path: 'florence2-base-ft/vision_encoder_int8.onnx',
    url: `${FLORENCE2}/onnx/vision_encoder_int8.onnx`,
    sha256: 'd7876c1ab0f7ec11998942ca189e99a775c5a4a912b813c7745d0f6fa9343487',
    bytes: 93_746_478,
    license: 'MIT',
  },
  {
    path: 'florence2-base-ft/embed_tokens_int8.onnx',
    url: `${FLORENCE2}/onnx/embed_tokens_int8.onnx`,
    sha256: '6b2258db1c8ee9b160576ccde3cd3814d83a2edaed0dd1c6ca9ff3c38fa62214',
    bytes: 39_390_433,
    license: 'MIT',
  },
  {
    path: 'florence2-base-ft/encoder_model_int8.onnx',
    url: `${FLORENCE2}/onnx/encoder_model_int8.onnx`,
    sha256: 'f4ad7a68f1fb875d3bcf735ea14a7021b7ba7e83baf7cf10289881b4ed6d9b85',
    bytes: 43_651_493,
    license: 'MIT',
  },
  {
    path: 'florence2-base-ft/decoder_model_merged_int8.onnx',
    url: `${FLORENCE2}/onnx/decoder_model_merged_int8.onnx`,
    sha256: 'f22f52f980c33df0efa15932c2f3db6d9d3595ce6387eca938b8cfe23dc4c641',
    bytes: 98_177_697,
    license: 'MIT',
  },
  {
    // Tokenizer, only for turning the probe's tokens into text on the computer (CLI).
    path: 'florence2-base-ft/tokenizer.json',
    url: `${FLORENCE2}/tokenizer.json`,
    sha256: 'd69dcdb2323e124ac4f800cb9863ddccea0d7bb11e16125e8df3bd60f2f8aeac',
    bytes: 2_297_961,
    license: 'MIT',
  },
];

/** Manifest path of a Florence-2 probe file. */
export const florence2File = (name: string): string => `florence2-base-ft/${name}`;

export const PADDLE_DET_FILE = 'paddleocr/PP-OCRv5_mobile_det.onnx';
export const PADDLE_REC_FILE = 'paddleocr/latin_PP-OCRv5_mobile_rec.onnx';
export const PADDLE_REC_DICT_FILE = 'paddleocr/latin_PP-OCRv5_mobile_rec.yml';
export const TESSDATA_DIR = 'tessdata_fast';

/** Size and checksum of a manifest file for the use-time integrity check. */
export function expectedFile(path: string): ExpectedFile {
  const file = MODEL_FILES.find((f) => f.path === path);
  if (!file) throw new Error(`${path} is not in the model manifest.`);
  return { name: file.path, bytes: file.bytes, sha256: file.sha256 };
}

/** Manifest paths of the Tesseract language data. */
export const tessdataFile = (lang: string): string => `${TESSDATA_DIR}/${lang}.traineddata`;
