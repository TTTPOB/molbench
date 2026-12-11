const orfFrameToColorMap: Record<number, string> = {
  0: "#FF4040",
  1: "#5E8804",
  2: "#17569B"
};
export default orfFrameToColorMap;

export const getOrfColor = (orf: { frame: number }) => {
  return orfFrameToColorMap[orf.frame];
};
