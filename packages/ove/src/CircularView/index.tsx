import { useTranslation } from "@molbench/i18n";
import Labels from "./Labels";
import SelectionLayer from "./SelectionLayer";
import Caret from "./Caret";
import Axis, { axisInnerDepth } from "./Axis";
import Orf from "./Orf";
import Feature from "./Feature";
import Primer from "./Primer";
import sortBy from "lodash/sortBy";
import { normalizePositionByRangeLength, getPositionFromAngle, getRangeLength, getOverlapsOfPotentiallyCircularRanges, getSequenceWithinRange } from '@molbench/utils/coordinates';
import React, { useLayoutEffect, useRef, useState, useMemo, useContext, createContext, useEffect } from "react";
import drawAnnotations from "./drawAnnotations";
import "./style.css";
import { getOrfColor } from "@molbench/core/editor/orfFrameToColorMap";
import { getSingular } from "../utils/annotationTypes";
import { map, flatMap } from "lodash-es";

import { getAllSelectionLayers } from "../utils/selectionLayer";
import classNames from "classnames";
import { positionCutsites } from "./positionCutsites";
import { CircularZoomMinimap } from "./CircularZoomMinimap";
import { normalizeAngleRange } from "./normalizeAngleRange";
import { centerNameMidWidth, CENTER_NAME_LINE_HEIGHT, CENTER_NAME_MAX_FONT_SIZE, CENTER_NAME_MAX_LINES, fitCenterName } from "./centerNameFit";
import { createCanvasTextMeasurer } from "../utils/canvasTextWidth";
import { CircularDnaSequence, letterInset } from "./CircularDnaSequence";
import { VeTopRightContainer } from "./VeTopRightContainer";
import type { CircularDrawScene, DrawingAnnotationLayerName } from '../drawing/index.tsx';
import type { PaintAnnotation, Label, DrawProps } from './drawAnnotations';
type NativeLayerName = Exclude<DrawingAnnotationLayerName, 'dnaSequences'>;
type GeneratedLayerName = 'dnaSequences';
type LayerBase = {
  zIndex?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  alwaysShow?: boolean;
  passLabels?: boolean;
  noTitle?: boolean;
  fontStyle?: React.CSSProperties['fontStyle'];
};
type LayerResult = NonNullable<ReturnType<typeof drawAnnotations>> | ReturnType<typeof Axis> | ReturnType<typeof Labels>;
type StaticFrame = Parameters<typeof Labels>[0] & Pick<Parameters<typeof Axis>[0], 'radius' | 'rotationRadians' | 'isProtein'> & {
  innerRadius: number;
  outerRadius: number;
  sequenceLength: number;
};
type AnnotationLayer = LayerBase & Partial<DrawProps> & {
  layerName: NativeLayerName | GeneratedLayerName;
  isAnnotation: true;
};
type StaticLayer = LayerBase & Partial<Parameters<typeof Labels>[0]> & {
  layerName: 'axis' | 'caret' | 'selectionLayer' | 'labels' | 'sequenceChars';
  isAnnotation?: false;
  Annotation?: (props: StaticFrame) => LayerResult | React.ReactElement | null;
};
type Layer = AnnotationLayer | StaticLayer;
const BASE_RADIUS = 70;
// Fallback for an additional selection layer that marks a range without a colour.
const additionalSelectionColor = "#93C5FD";
const CircularSelectionContext = createContext<CircularDrawScene | null>(null);

function CircularSelectionPaint({ radius, innerRadius, sequenceLength }: { radius: number; innerRadius: number; sequenceLength: number }) {
  const canonical = useContext(CircularSelectionContext);
  if (!canonical) throw new Error('Circular overlays require the mounted drawing scene.');
  const { additionalSelectionLayers, searchLayers, selectionLayer = {start:-1,end:-1}, showAminoAcidUnitAsCodon, searchLayerRightClicked, selectionLayerRightClicked, searchLayerClicked, sequenceData } = canonical;
  const isProtein = sequenceData.isProtein;
    //DRAW SELECTION LAYER
    const additionalCount = (additionalSelectionLayers || []).length;
    return getAllSelectionLayers({
      additionalSelectionLayers,
      searchLayers,
      selectionLayer
    })
      .map(function (layer, index) {
        // Extra layers read their own colour. A caller that only marks a range
        // without a colour still gets a visible band; the editor's own selection
        // and search layers keep their previous defaults.
        const segmentLayer = index < additionalCount && !layer.color
          ? { ...layer, color: additionalSelectionColor }
          : layer;
        if (
          ((segmentLayer.caretPosition !== undefined && segmentLayer.caretPosition >= 0) || segmentLayer.start >= 0 && segmentLayer.end >= 0) &&
          sequenceLength > 0
        ) {
          return (
            <SelectionLayer
              key={"veCircularViewSelectionLayer" + index}
              {...{
                index,
                showAminoAcidUnitAsCodon,
                isDraggable: true,
                isProtein,
                selectionLayer: segmentLayer,
                onRightClicked: segmentLayer.isSearchLayer
                  ? searchLayerRightClicked
                  : selectionLayerRightClicked,
                onClick: segmentLayer.isSearchLayer
                  ? searchLayerClicked
                  : undefined,
                sequenceLength,
                radius,
                innerRadius
              }}
            />
          );
        } else {
          return null;
        }
      })
      .filter(el => {
        return !!el;
      });
  }


function CircularCaretPaint({ radius, innerRadius, sequenceLength }: { radius: number; innerRadius: number; sequenceLength: number }) {
  const canonical = useContext(CircularSelectionContext);
  if (!canonical) throw new Error('Circular overlays require the mounted drawing scene.');
  const { caretPosition = -1, selectionLayer = {start:-1,end:-1}, showAminoAcidUnitAsCodon, sequenceData } = canonical;
  const isProtein = sequenceData.isProtein;
    //DRAW CARET
    if (
      caretPosition !== -1 &&
      selectionLayer.start < 0 &&
      sequenceLength >= 0
    ) {
      //only render if there is no selection layer
      return (
        <Caret
          key="veCircularViewCaret"
          {...{
            caretPosition,
            showAminoAcidUnitAsCodon,
            sequenceLength,
            isProtein,
            innerRadius,
            outerRadius: radius
          }}
        />
      );
    }
  }



export function CircularView(props: CircularDrawScene) {
  const { t } = useTranslation("ove");
  const rotationRadians = props.rotationRadians ?? 0;
  const _zoomLevel = props.zoomLevel ?? 1;
  const { sequenceData } = props;
  const { sequence = "atgc" } = sequenceData;
  const sequenceLength = sequenceData.noSequence ? sequenceData.size : sequence.length;
  if (typeof sequenceLength !== 'number') throw new Error('A sequence-free map requires its size');
  const circRef = useRef<SVGCircleElement>(null);
  // The name element carries the inherited font; its computed style feeds the canvas measurement.
  const centerNameElement = useRef<HTMLDivElement | null>(null);
  const [mapScreenScale, setMapScreenScale] = useState(1);
  let zoomLevel = _zoomLevel;

  let smallZoom = 1;
  if (_zoomLevel < 1) {
    smallZoom = _zoomLevel;
    zoomLevel = 1;
  }

  const {
    //set defaults for all of these vars
    width = 400,
    height = 400,
    fitToContent = false,
    noRedux,
    readOnly,
    hideName = false,
    editorName,
    showAminoAcidUnitAsCodon,
    smartCircViewLabelRender,
    showCicularViewInternalLabels,
    annotationHeight = 15,
    spaceBetweenAnnotations = 2,
    annotationVisibility = {},
    annotationLabelVisibility = {},
    labelLineIntensity,
    fontHeightMultiplier,
    labelSize,
    nameFontSizeCircularView = 14,
    fullScreen
  } = props;

  const sequenceName = hideName ? "" : sequenceData.name || "";
  let annotationsSvgs: React.ReactNode[] = [];

  const { isProtein } = sequenceData;

  const svgWidth = Math.max(Number(width) || 300);
  const svgHeight = Math.max(Number(height) || 300);
  const percentOfCircle = ((1 / zoomLevel) * Math.min(svgWidth, 800)) / 800;
  const isZoomedIn = zoomLevel !== 1;
  let radius = BASE_RADIUS;
  const rotation = 2 * Math.PI - rotationRadians; //get radians

  let rangeToShowLength = sequenceLength;
  let rangeToShow = { start: 0, end: Math.max(sequenceLength - 1, 0) };
  let visibleAngleRange: ReturnType<typeof normalizeAngleRange> | undefined;
  if (isZoomedIn) {
    const visibleAngle = Math.PI * percentOfCircle;
    radius = Math.max(BASE_RADIUS, svgWidth / Math.sin(visibleAngle / 2) / 2);

    visibleAngleRange = normalizeAngleRange({
      start: rotation - visibleAngle / 2,
      end: rotation + visibleAngle / 2
    });
    const rangeToShowStart = getPositionFromAngle(
      visibleAngleRange.start,
      sequenceLength,
      undefined
    );
    const rangeToShowEnd = getPositionFromAngle(
      visibleAngleRange.end,
      sequenceLength,
      undefined
    );
    rangeToShow = {
      start: normalizePositionByRangeLength(rangeToShowStart, sequenceLength, undefined),
      end: normalizePositionByRangeLength(rangeToShowEnd, sequenceLength, undefined)
    };

    rangeToShowLength = getRangeLength(rangeToShow, sequenceLength);
  }
  const innerRadius = radius - 10;
  const initialRadius = radius;
  const showSeq =
    rangeToShowLength < 140 && (isZoomedIn || sequenceLength < 50);
  const showSeqText = rangeToShowLength < 80;

  //RENDERING CONCEPTS:
  //-"Circular" annotations get a radius, and a curvature based on their radius:
  //<CircularFeature>
  //-Then we rotate the annotations as necessary (and optionally flip them):
  //<PositionAnnotationOnCircle>

  // Static geometry is independent of canonical caret/range updates.
  const scene = useMemo(() => {
    let compactLabelIds: readonly string[] | undefined;
    let radius = initialRadius, backboneOuterRadius = initialRadius + 4, backboneInnerRadius = initialRadius;
    let labels: Label[] = [], annotationsSvgs: React.ReactNode[] = [];
  const primerTrackLanes = { forward: new Map<number, number>(), reverse: new Map<number, number>() };
  const hasInnerPrimers = annotationVisibility.primers && Object.values(sequenceData.primers || {}).some(annotation => !annotation.forward);
  const axisInsetPixels = annotationVisibility.axis
    ? (hasInnerPrimers ? 14 : 0) + axisInnerDepth({ showNumbers: !!annotationVisibility.axisNumbers, screenScale: 1 }) + 3
    : 0;
  const layersToDraw: Layer[] = [
    { zIndex: 10, layerName: "sequenceChars" },
    {
      zIndex: 20,
      layerName: "features",
      isAnnotation: true,
      spaceAfter: 5
    },

    ...(annotationVisibility.axis
      ? [
          {
            zIndex: 0,
            layerName: "axis",
            // Ticks and numbers sit inside the ring, past any inner primer lanes.
            Annotation: frame => Axis({ ...frame, sourceColors: props.sourceColors, rangeToShow,
              showNumbers: !!annotationVisibility.axisNumbers, screenScale: mapScreenScale,
              innerClearance: hasInnerPrimers ? 14 / mapScreenScale : 0 }),
            spaceBefore: axisInsetPixels / mapScreenScale,
            spaceAfter: 5
          }

        ] satisfies Layer[]
      : []),
    {
      zIndex: showSeq && showSeqText && annotationVisibility.sequence ? 25 : 10,
      layerName: "cutsites",
      fontStyle: "italic",
      detailRows: showSeq && showSeqText && annotationVisibility.sequence ? (annotationVisibility.reverseSequence ? 2 : 1) : undefined,
      useStartAngle: true,
      allOnSameLevel: true,
      noHeight: true,
      addHeight: false,
      positionBy: positionCutsites,
      isAnnotation: true
    },
    ...(showSeq && annotationVisibility.sequence
      ? [
          {
            layerName: "dnaSequences",
            annotationType: "dnaSequences",
            noTitle: true,
            Annotation: CircularDnaSequence,
            isAnnotation: true,
            annotationProps: {
              showReverseSequence: annotationVisibility.reverseSequence,
              showDnaColors: annotationVisibility.dnaColors,
              showSeqText
            },
            noHover: true,
            annotations: getSequenceWithinRange(rangeToShow, sequence)
              .split("")
              .map((letter: string, i: number) => {
                const pos = rangeToShow.start + i, base = pos % sequenceLength;
                return {
                  className: `ve-dna-letter-${pos}`,
                  start: pos,
                  end: pos,
                  letter,
                  sourceColor: props.sourceColors?.find(run => run.start <= base && base < run.end)?.color
                };
              }),
            useCenter: true,
            passAnnotation: true,
            allOnSameLevel: true,
            addHeight: true,
            alwaysShow: true,
            showLabels: false,
            spaceBefore: letterInset,
            spaceAfter: annotationVisibility.reverseSequence ? 20 : 5
          }
        ] satisfies Layer[]
      : []),
    {
      zIndex: 15,
      alwaysShow: true,
      layerName: "caret",
      Annotation: ({ radius }: { radius: number }) => <CircularCaretPaint key="live-caret" radius={radius} innerRadius={innerRadius} sequenceLength={sequenceLength} />
    },

    {
      zIndex: 10,
      alwaysShow: true,
      layerName: "selectionLayer",
      Annotation: ({ radius }: { radius: number }) => <CircularSelectionPaint key="live-selection" radius={radius} innerRadius={innerRadius} sequenceLength={sequenceLength} />,
      spaceAfter: 10
    },
    {
      zIndex: 20,
      layerName: "replacementLayers",
      isAnnotation: true,
      spaceAfter: 20
    },
    {
      zIndex: 20,
      layerName: "deletionLayers",
      isAnnotation: true,
      spaceAfter: 20
    },

    {
      zIndex: 20,
      Annotation: Orf,
      showLabels: false,
      getColor: annotation => {
        if (annotation.frame === undefined) throw new Error('An ORF glyph requires its reading frame.');
        return getOrfColor({ frame: annotation.frame });
      },
      layerName: "orfs",
      isAnnotation: true,
      spaceBefore: 10
    },
    {
      spaceBefore: 10,
      spaceAfter: 5,
      zIndex: 20,
      Annotation: Primer,
      isAnnotation: true,
      layerName: "primers",
      maxLevels: 2,
      reverseAnnotations: false,
      getAnnotationRadius: (annotation: PaintAnnotation, lane: number) => {
        // 1.5 screen-pixel clear gap after the ring and primer stroke edges.
        const lanes = annotation.forward ? primerTrackLanes.forward : primerTrackLanes.reverse;
        let laneIndex = lanes.get(lane);
        if (laneIndex === undefined) { laneIndex = lanes.size; lanes.set(lane, laneIndex); }
        const offset = (2.25 + laneIndex * 6) / mapScreenScale + .25;
        return annotation.forward ? backboneOuterRadius + offset : backboneInnerRadius - offset;
      },
      annotationHeight: 8,
      spaceBetweenAnnotations: 0,
      noHeight: true,
      passAnnotation: true,
      annotationProps: { viewportKey: [width, height, smallZoom, isZoomedIn].join(":") }
    },
    {
      zIndex: 20,
      layerName: "parts",
      isAnnotation: true,
      spaceBefore: 10,
      spaceAfter: 5
    },
    {
      zIndex: 20,
      layerName: "lineageAnnotations",
      isAnnotation: true,
      spaceBefore: 10,
      spaceAfter: 5
    },
    {
      zIndex: 20,
      layerName: "assemblyPieces",
      isAnnotation: true,
      spaceBefore: 10,
      spaceAfter: 5
    },
    {
      zIndex: 20,
      layerName: "warnings",
      isAnnotation: true,
      spaceBefore: 10,
      spaceAfter: 5
    },
    {
      zIndex: 30,
      alwaysShow: true,
      layerName: "labels",
      Annotation: Labels,
      circularViewWidthVsHeightRatio: width / height,
      passLabels: true,
      labelLineIntensity: labelLineIntensity,
      labelSize: labelSize,
      fontHeightMultiplier: fontHeightMultiplier,
      textScalingFactor: 700 / Math.min(width, height)
    }
  ];
  const output = layersToDraw
    .map(layer => {
      const {
        layerName,
        Annotation,
        fontStyle,
        alwaysShow,
        isAnnotation,
        spaceBefore = 0,
        spaceAfter = 0,
        zIndex,
        passLabels,
        noTitle,
        ...rest
      } = layer;
      if (!(alwaysShow || annotationVisibility[layerName])) {
        return null;
      }
      if (fitToContent && passLabels && !Object.keys(labels).length) return null;
      //DRAW FEATURES
      let comp: React.ReactNode;
      let results: LayerResult | React.ReactElement | null;

      const singularName = getSingular(layerName);
      radius += spaceBefore;

      const sharedProps = {
        radius: layerName === "primers" ? backboneOuterRadius : radius,
        innerRadius: BASE_RADIUS,
        outerRadius: radius,
        noRedux,
        isProtein,
        overviewDiameter: props.overviewLabels ? Math.min(svgWidth, svgHeight) : undefined,
        smartCircViewLabelRender,
        isZoomedIn,
        compactLabelViewport: props.compactLabelList ? { width: svgWidth, height: svgHeight, camera: props.compactLabelList.cameraArea,
          axisInsetPixels, radiusWithoutAxisInset: radius - axisInsetPixels / mapScreenScale } : undefined,
        extraSideSpace: Math.max(0, width - height),
        circularViewWidthVsHeightRatio: width / height,
        textScalingFactor: 700 / Math.min(width, height),
        onClick: props[`${singularName}Clicked`],
        onDoubleClick: props[`${singularName}DoubleClicked`],
        onRightClicked: props[`${singularName}RightClicked`],
        sequenceLength,
        editorName,
        selectedAnnotations: props.selectedAnnotations,
        showCicularViewInternalLabels,
        ...rest
      };
      if (isAnnotation) {
        //we're drawing features/cutsites/primers/orfs/etc (something that lives on the seqData)
        if (!map(sequenceData[layerName]).length && !alwaysShow) {
          radius -= spaceBefore;
          return null;
        }

        const trimmedAnnotations = flatMap(
          Object.values<PaintAnnotation>(layer.annotations || sequenceData[layerName] || {}),
          range => {
            const overlapOfRanges = getOverlapsOfPotentiallyCircularRanges(
              range,
              rangeToShow,
              sequenceLength,
              true
            );
            if (!overlapOfRanges || !overlapOfRanges.length) return [];
            return range;
          }
        );

        results = drawAnnotations({
          readOnly,
          noTitle,
          rotationRadians,
          Annotation: Annotation || Feature,
          fontStyle: fontStyle,
          annotationType: layer.annotationType ?? (layer.layerName === 'dnaSequences' ? layer.layerName : getSingular(layer.layerName)),
          type: singularName,
          reverseAnnotations: true,
          showLabels: !(annotationLabelVisibility[layerName] === false),
          annotations: trimmedAnnotations,
          annotationHeight,
          spaceBetweenAnnotations,
          ...sharedProps,
          ...props[`${singularName}Options`]
        });
      } else {
        //we're drawing axis/selectionLayer/labels/caret/etc (something that doesn't live on the seqData)
        if (!Annotation) throw new Error('A visible static map layer requires its renderer.');
        results = Annotation({
          rotationRadians: rotationRadians,
          ...(passLabels && { labels }),
          ...sharedProps
        });
      }
      if (React.isValidElement(results)) {
        comp = results;
      } else if (results && 'component' in results) {
        // Update the radius, labels, and svg from layout metadata.
        radius += results.height || 0;
        // Keep one primer track just outside the finished DNA ring, independent
        // of overlaps and later view/annotation layers. Features remain inside.
        if (layerName === "features") { backboneInnerRadius = radius; backboneOuterRadius = radius + 4; }
        if (layerName === "axis" && 'innerRadius' in results && 'outerRadius' in results) { backboneInnerRadius = results.innerRadius; backboneOuterRadius = results.outerRadius; }
        //tnr: we had been storing labels as a keyed-by-id object but that caused parts and features with the same id to override eachother
        labels = [...map(labels), ...map('labels' in results ? results.labels : {})];
        if ("compactLabelIds" in results) compactLabelIds = results.compactLabelIds;
        comp = results.component;
      }
      radius += spaceAfter;
      return {
        result: comp,
        zIndex
      };
    })
    .filter(i => i !== null);

  annotationsSvgs = sortBy(output, "zIndex").reduce<React.ReactNode[]>(function (arr, { result }) {
    return arr.concat(result);
  }, []);

    const axisRadius = (backboneInnerRadius + backboneOuterRadius) / 2;
    return { radius, axisRadius, annotationsSvgs, compactLabelIds };
  // Annotation callbacks/options are part of the static scene contract.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequenceData, mapScreenScale, fitToContent, props.overviewLabels, Boolean(props.compactLabelList), annotationVisibility, annotationLabelVisibility, readOnly, noRedux, width, height, smallZoom, isZoomedIn, rotationRadians, rangeToShow.start, rangeToShow.end, rangeToShowLength, visibleAngleRange?.start, visibleAngleRange?.end, sequenceLength, initialRadius, innerRadius, annotationHeight, spaceBetweenAnnotations, showSeq, showSeqText, showCicularViewInternalLabels, smartCircViewLabelRender, editorName, props.sourceColors, labelLineIntensity, labelSize, fontHeightMultiplier, t,
    props.featureClicked, props.featureDoubleClicked, props.featureRightClicked, props.featureOptions, props.primerClicked, props.primerDoubleClicked, props.primerRightClicked, props.primerOptions, props.cutsiteClicked, props.cutsiteDoubleClicked, props.cutsiteRightClicked, props.cutsiteOptions, props.partClicked, props.partDoubleClicked, props.partRightClicked, props.partOptions, props.orfClicked, props.orfDoubleClicked, props.orfRightClicked, props.orfOptions, props.replacementLayerClicked, props.replacementLayerDoubleClicked, props.replacementLayerRightClicked, props.replacementLayerOptions, props.deletionLayerClicked, props.deletionLayerDoubleClicked, props.deletionLayerRightClicked, props.deletionLayerOptions, props.lineageAnnotationClicked, props.lineageAnnotationDoubleClicked, props.lineageAnnotationRightClicked, props.lineageAnnotationOptions, props.assemblyPieceClicked, props.assemblyPieceDoubleClicked, props.assemblyPieceRightClicked, props.assemblyPieceOptions, props.warningClicked, props.warningDoubleClicked, props.warningRightClicked, props.warningOptions]);
  radius = scene.radius;
  annotationsSvgs = scene.annotationsSvgs;

  const labelStrip = scene.compactLabelIds ? props.compactLabelList : undefined;
  const cameraInset = labelStrip?.cameraArea.height ?? 0;
  const availableHeight = Math.max(1, svgHeight - cameraInset - (labelStrip?.height ?? 0));
  const drawingHeight = labelStrip ? Math.min(svgWidth, availableHeight) : availableHeight;
  const drawingTop = cameraInset + (availableHeight - drawingHeight) / 2;
  const widthToUse = Math.max(Number(width) || 300);
  const heightToUse = Math.max(Number(height) || 300);
  // The editor keeps breathing room; a read-only thumbnail fits its actual scene.
  if (!fitToContent && radius < 150) radius = 150;
  // The centre name fits the ring's inner disk: the normal view uses the true inner radius in
  // drawing units, the zoomed HTML overlay uses its container minus the 20px side padding.
  const centerNameFont = nameFontSizeCircularView ?? CENTER_NAME_MAX_FONT_SIZE;
  const zoomedName = isZoomedIn;
  const centerNameWidth = zoomedName ? Math.max(0, widthToUse - 40) : centerNameMidWidth(innerRadius) * 2;
  const centerNameHeight = zoomedName ? heightToUse - 40 : innerRadius - 15;
  // The length subtitle shares the box with the name on the same line-height grid.
  const centerNameBudget = centerNameHeight - 10 * CENTER_NAME_LINE_HEIGHT;
  // Measure with the font the name actually inherits, read from the mounted element; canvas
  // widths are only final once that font loads, and without a FontFaceSet the canvas falls
  // back immediately so the name still renders.
  const [centerNameFontSpec, setCenterNameFontSpec] = useState<{ style: string; weight: string; family: string } | null>(null);
  const [centerNameFontsReady, setCenterNameFontsReady] = useState(() => !document.fonts);
  const centerNameMeasure = useMemo(() => createCanvasTextMeasurer(), []);
  useLayoutEffect(() => {
    const element = centerNameElement.current;
    if (!element) return;
    const style = getComputedStyle(element);
    // Keep the shorthand parts separate; the size joins between weight and family when measuring.
    const spec = { style: style.fontStyle, weight: style.fontWeight, family: style.fontFamily };
    setCenterNameFontSpec(previous => previous && previous.style === spec.style && previous.weight === spec.weight && previous.family === spec.family ? previous : spec);
  }, [zoomedName]);
  useEffect(() => {
    if (centerNameFontsReady || !document.fonts || !centerNameFontSpec) return;
    let mounted = true;
    const family = centerNameFontSpec.family.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    document.fonts.load(centerNameFont + 'px "' + family + '"').catch(() => undefined).then(() => {
      if (!mounted) return;
      centerNameMeasure.clear();
      setCenterNameFontsReady(true);
    });
    return () => { mounted = false; };
  }, [centerNameFontsReady, centerNameFont, centerNameFontSpec, centerNameMeasure]);
  // Fit once per name, box, font size and resolved font; selection and other props must not re-tokenise.
  const centerNameLines = useMemo(() => {
    if (hideName) return [];
    const spec = centerNameFontSpec ?? { style: 'normal', weight: '400', family: 'sans-serif' };
    return fitCenterName(sequenceName, centerNameWidth, centerNameBudget,
      (text, fontSize) => centerNameMeasure(text, `${spec.style} ${spec.weight} ${fontSize}px ${spec.family}`), centerNameFont, CENTER_NAME_MAX_LINES);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideName, sequenceName, centerNameWidth, centerNameBudget, centerNameMeasure, centerNameFont, centerNameFontSpec, centerNameFontsReady]);
  useLayoutEffect(() => {
    // Environments without SVG layout (print clones, jsdom) keep the 1:1 scale.
    const matrix = circRef.current?.getScreenCTM?.();
    if (!matrix) return;
    const scale = Math.hypot(matrix.a, matrix.b);
    if (scale > 0 && Math.abs(scale - mapScreenScale) > .0001) setMapScreenScale(scale);
  }, [mapScreenScale, radius, svgWidth, svgHeight, smallZoom, isZoomedIn]);
  const proteinUnits = showAminoAcidUnitAsCodon ? "codons" : "AAs";
  const bpTitle = isProtein
    ? `${Math.floor(sequenceLength / 3)} ${proteinUnits}`
    : `${sequenceLength} bps`;
  const nameEl = (
    <div
      className="veSequenceName"
      style={{
        position: "absolute",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        display: "flex",
        justifyContent: "center",
        alignItems: isZoomedIn || smallZoom < 1 ? "end" : "center",
        paddingLeft: isZoomedIn || smallZoom < 1 ? 20 : 0,
        paddingRight: isZoomedIn || smallZoom < 1 ? 20 : 0,
        textAlign: "center",

        zIndex: 1
      }}
    >
      <div style={{ marginBottom: isZoomedIn || smallZoom < 1 ? 80 : 0 }}>
        <div
          ref={centerNameElement}
          title={sequenceName}
          className="veCircularViewTextWrapper"
          style={{
            textAlign: "center",
            overflow: "hidden",
            // Only the name itself catches the pointer so its title can hover; the surrounding
            // layer stays transparent to gestures.
            pointerEvents: "auto",
            width: centerNameWidth,
            maxHeight: centerNameBudget,
            fontSize: centerNameFont
          }}
        >
          {centerNameLines.map((line, index) => (
            <div key={index} style={{ fontSize: line.fontSize, lineHeight: String(CENTER_NAME_LINE_HEIGHT), whiteSpace: "nowrap" }}>
              {line.text}
            </div>
          ))}
        </div>
        <span title={bpTitle} style={{ fontSize: 10, lineHeight: String(CENTER_NAME_LINE_HEIGHT) }}>
          {bpTitle}
        </span>
      </div>
    </div>
  );

  return (
    <div
      style={{
        width: widthToUse,
        height: heightToUse,
        position: "relative",
        overflow: "hidden",
        userSelect: "none"
      }}
      className={classNames("veCircularView", props.className)}
    >
      {!hideName && isZoomedIn && nameEl}

      <div>
          <svg
            key="circViewSvg"
            style={{
              overflow: "visible",
              display: "block",
              marginTop: drawingTop
            }}
            className="circularViewSvg"
              data-drawing-root=""
            viewBox={
              isZoomedIn
                ? `${-svgWidth / 2 / smallZoom},${
                    -svgHeight / 2 / smallZoom -
                    (!isZoomedIn ? 0 : initialRadius + BASE_RADIUS * 2 - 100)
                  },${svgWidth / smallZoom},${svgHeight / smallZoom}`
                : `-${radius} -${radius} ${radius * 2} ${radius * 2}`
            }
            width={svgWidth}
            height={drawingHeight}
          >
            <g transform={`rotate(${rotationRadians * 180 / Math.PI})`}>
              {/* {isZoomedIn && (

              )} */}
              <circle
                ref={circRef}
                r={scene.axisRadius}
                style={{ opacity: 0, pointerEvents: "none" }}
                className="veHiddenAxis"
                data-drawing-axis=""
              ></circle>
              <CircularSelectionContext.Provider value={props}>{annotationsSvgs}</CircularSelectionContext.Provider>
              {props.renderAxisOverlay?.(scene.axisRadius)}
              {!hideName && !isZoomedIn && (
                <foreignObject
                  x={-centerNameWidth / 2}
                  y={-centerNameHeight / 2}
                  width={centerNameWidth}
                  height={centerNameHeight}
                  transform={`rotate(${(-rotationRadians * 180) / Math.PI})`}
                >
                  <div
                    {...{ xmlns: "http://www.w3.org/1999/xhtml" }}
                    key="circViewSvgCenterText"
                    className="veCircularViewMiddleOfVectorText"
                  >
                    <div
                      ref={centerNameElement}
                      title={sequenceName}
                      className="veCircularViewTextWrapper"
                      style={{
                        textAlign: "center",
                        overflow: "hidden",
                        width: centerNameWidth,
                        maxHeight: centerNameBudget,
                        fontSize: centerNameFont
                      }}
                    >
                      {centerNameLines.map((line, index) => (
                        <div key={index} style={{ fontSize: line.fontSize, lineHeight: String(CENTER_NAME_LINE_HEIGHT), whiteSpace: "nowrap" }}>
                          {line.text}
                        </div>
                      ))}
                    </div>
                    <span title={bpTitle} style={{ fontSize: 10, lineHeight: String(CENTER_NAME_LINE_HEIGHT) }}>
                      {bpTitle}
                    </span>
                  </div>
                </foreignObject>
              )}
            </g>
          </svg>
          {scene.compactLabelIds && labelStrip?.render(scene.compactLabelIds)}
          <VeTopRightContainer {...{ fullScreen }}>
            {isZoomedIn && (
              <CircularZoomMinimap
                rotationRadians={rotationRadians}
                percentOfCircle={percentOfCircle}
              ></CircularZoomMinimap>
            )}
          </VeTopRightContainer>
        </div>

    </div>
  );
}

export default CircularView;
