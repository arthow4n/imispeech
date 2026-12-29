// The preparation tools and the browser use the same Swedish checkpoint.
// Keep hosting/worker.mjs's fixed dependency list in sync with these choices.
export const swedish = {
  name:'onnx-community/kb-whisper-tiny-ONNX',revision:'7b613f21a08eb56429420a486c47bd8a66dbe507',
  dtype:{encoder_model:'q8',decoder_model_merged:'fp16'},downloadMB:100,modelBytes:73714729
}
export const multilingual = {
  name:'Xenova/whisper-tiny',revision:'5332fcc35e32a33b86612b9a57a89be7906102b1',
  dtype:'q8',downloadMB:65,modelBytes:43622127
}
export const forLanguage = language => language === 'sv' ? swedish : multilingual
