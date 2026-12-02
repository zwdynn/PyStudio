import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, ScrollView } from '@tarojs/components';
import Taro from '@tarojs/taro';
import type { VisitStep } from './types';
import styles from './index.module.scss';

const TYPEWRITER_INTERVAL = 40;
const DEFAULT_DONE_TEXT = '你已完成食品科学与工程学院的实地探索！';
/** 图组滚动换算：横向累计宽度 rpx（普通 660 / 横向宽卡 720），纵向每项 500 */
const GALLERY_STEP_H = 660;
const GALLERY_STEP_H_LAND = 720;
const GALLERY_STEP_V = 500;

interface OptionState {
  letter: string;
  text: string;
  state: string;
}

interface VisitScriptProps {
  script: VisitStep[];
  doneText?: string;
  onDone?: () => void;
  onFinishNext?: () => void;
  onExit?: () => void;
}

interface ScrollDetail {
  scrollLeft: number;
  scrollTop: number;
}

export default function VisitScript({
  script,
  doneText,
  onDone,
  onFinishNext,
  onExit
}: VisitScriptProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [typing, setTyping] = useState(false);
  const [typedDone, setTypedDone] = useState(false);
  const [options, setOptions] = useState<OptionState[]>([]);
  const [answered, setAnswered] = useState(false);
  const [galleryCur, setGalleryCur] = useState(0);
  const [fullImg, setFullImg] = useState('');

  const typeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rpxRef = useRef(1);
  const doneNotifiedRef = useRef(false);

  const step = script[stepIndex] as VisitStep | undefined;

  const galleryItems = step && step.type === 'gallery' ? step.items || [] : [];
  const galleryDir = step && step.type === 'gallery' ? step.dir || 'h' : 'h';
  const galleryHasCap = galleryItems.some((it) => !!it.cap);
  const galleryCaption = galleryItems[galleryCur] ? galleryItems[galleryCur].cap || '' : '';

  const galleryCum = useMemo(() => {
    if (!step || step.type !== 'gallery') return [];
    const cum: number[] = [];
    let acc = 0;
    (step.items || []).forEach((it) => {
      cum.push(acc);
      if (step.dir === 'v') {
        acc += GALLERY_STEP_V;
      } else {
        acc += it.orient === 'l' ? GALLERY_STEP_H_LAND : GALLERY_STEP_H;
      }
    });
    return cum;
  }, [step]);

  function clearTypeTimer() {
    if (typeTimerRef.current) {
      clearInterval(typeTimerRef.current);
      typeTimerRef.current = null;
    }
  }

  useEffect(() => {
    rpxRef.current = Taro.getSystemInfoSync().windowWidth / 750;
  }, []);

  // 切换步骤：重置阶段状态，并按需启动打字机
  useEffect(() => {
    clearTypeTimer();
    setTyped('');
    setTyping(false);
    setTypedDone(false);
    setAnswered(false);
    setGalleryCur(0);
    setFullImg('');

    if (!step) return undefined;

    if (step.type === 'qa') {
      setOptions((step.options || []).map((o) => ({ letter: o.letter, text: o.text, state: '' })));
      return undefined;
    }

    if (step.type === 'text' || step.type === 'photo') {
      const full = step.text || '';
      if (!full) {
        setTypedDone(true);
        return undefined;
      }
      let i = 0;
      setTyping(true);
      typeTimerRef.current = setInterval(() => {
        i += 1;
        setTyped(full.slice(0, i));
        if (i >= full.length) {
          clearTypeTimer();
          setTyping(false);
          setTypedDone(true);
        }
      }, TYPEWRITER_INTERVAL);
    }

    return clearTypeTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex, script]);

  // done 阶段只触发一次进度回调
  useEffect(() => {
    if (step && step.type === 'done' && !doneNotifiedRef.current) {
      doneNotifiedRef.current = true;
      onDone?.();
    }
  }, [step, onDone]);

  function goNext() {
    if (stepIndex + 1 < script.length) {
      setStepIndex(stepIndex + 1);
    }
  }

  // 文字 / 单独图阶段点击：没打完先补全，打完进入下一步
  function onTapNext() {
    if (!step) return;
    if (typing) {
      clearTypeTimer();
      setTyped(step.text || '');
      setTyping(false);
      setTypedDone(true);
      return;
    }
    if (stepIndex + 1 >= script.length) {
      onFinishNext?.();
      return;
    }
    setStepIndex(stepIndex + 1);
  }

  // 定位阶段：模拟已到达
  function onMockArrive() {
    goNext();
  }

  // 手动划动图组：按累计位置切换当前图与逐图说明
  function onGalleryScroll(e: { detail: ScrollDetail }) {
    const n = galleryItems.length;
    if (!n) return;
    const pos = galleryDir === 'h' ? e.detail.scrollLeft : e.detail.scrollTop;
    const posRpx = pos / rpxRef.current;
    let index = n - 1;
    for (let j = 1; j < galleryCum.length; j++) {
      if (posRpx < galleryCum[j]) {
        index = j - 1;
        break;
      }
    }
    if (index !== galleryCur) {
      setGalleryCur(index);
    }
  }

  // 问答选项判定
  function onTapOption(index: number) {
    if (answered || !step || step.type !== 'qa') return;
    const opt = options[index];
    if (!opt) return;
    const answerLetter = step.answer || '';
    setOptions(
      options.map((o) => {
        let state = 'optionDim';
        if (o.letter === answerLetter) state = 'optionCorrect';
        else if (o.letter === opt.letter) state = 'optionWrong';
        return { letter: o.letter, text: o.text, state };
      })
    );
    setAnswered(true);
  }

  function renderPhotoDialog() {
    return (
      <View className={styles.photoDialog}>
        <View className={styles.photoSpeaker}>稻米小精灵</View>
        <View className={styles.photoDialogBody}>
          <Text className={styles.photoDialogText}>
            {typed}
            {typing && <Text className={styles.photoDialogCursor}>▍</Text>}
          </Text>
        </View>
        <View className={styles.photoContinue} onClick={onTapNext}>
          继续 ▶
        </View>
      </View>
    );
  }

  return (
    <View className={styles.visitPage}>
      {/* 文字阶段：浅黄背景 + 中央打字机 */}
      {step && step.type === 'text' && (
        <View className={styles.textPhase} onClick={onTapNext}>
          {step.label && <View className={styles.textLabel}>{step.label}</View>}
          <View className={styles.textLine}>
            <Text className={styles.textContent}>{typed}</Text>
            <Text className={styles.textCursor}>▍</Text>
          </View>
          {typedDone && <View className={styles.textHint}>轻触屏幕继续</View>}
        </View>
      )}

      {/* 定位等待阶段 */}
      {step && step.type === 'locate' && (
        <View className={styles.locatePhase}>
          <View className={styles.locatePin}>📍</View>
          <View
            className={styles.locateBtn}
            hoverClass={styles.locateBtnHover}
            onClick={onMockArrive}
          >
            我已到达（测试用）
          </View>
        </View>
      )}

      {/* 竖屏单独图：满屏背景 + 浮现对话框 */}
      {step && step.type === 'photo' && step.orient === 'portrait' && (
        <View className={styles.photoFull}>
          {step.title && <View className={styles.photoTitle}>{step.title}</View>}
          <Image
            className={styles.photoFullImg}
            src={step.img || ''}
            mode='aspectFill'
            onClick={() => setFullImg(step.img || '')}
          />
          <View className={styles.photoFullDialog}>
            <View className={styles.photoSpeaker}>稻米小精灵</View>
            <View className={styles.photoDialogBody}>
              <Text className={styles.photoDialogText}>
                {typed}
                {typing && <Text className={styles.photoDialogCursor}>▍</Text>}
              </Text>
            </View>
            <View className={styles.photoContinue} onClick={onTapNext}>
              继续 ▶
            </View>
          </View>
        </View>
      )}

      {/* 竖屏展板（需看全）：等比缩小到全身可见 + 浮现对话框 */}
      {step && step.type === 'photo' && step.orient === 'fit' && (
        <View className={`${styles.photoFit} ${step.up ? styles.photoFitUp || '' : ''}`}>
          {step.title && (
            <View className={`${styles.photoTitle} ${styles.photoTitleSm}`}>{step.title}</View>
          )}
          <Image
            className={styles.photoFitImg}
            src={step.img || ''}
            mode='widthFix'
            onClick={() => setFullImg(step.img || '')}
          />
          <View className={styles.photoFullDialog}>
            <View className={styles.photoSpeaker}>稻米小精灵</View>
            <View className={styles.photoDialogBody}>
              <Text className={styles.photoDialogText}>
                {typed}
                {typing && <Text className={styles.photoDialogCursor}>▍</Text>}
              </Text>
            </View>
            <View className={styles.photoContinue} onClick={onTapNext}>
              继续 ▶
            </View>
          </View>
        </View>
      )}

      {/* 横屏单独图：满宽照片框 + 下方对话框（居中） */}
      {step && step.type === 'photo' && step.orient !== 'portrait' && step.orient !== 'fit' && (
        <View className={styles.photoLand}>
          {step.title && (
            <View
              className={`${styles.photoTitle} ${styles.photoTitleSm} ${styles.photoTitleFlow}`}
            >
              {step.title}
            </View>
          )}
          <View className={styles.photoLandFrame}>
            <Image
              className={styles.photoLandImg}
              src={step.img || ''}
              mode='widthFix'
              onClick={() => setFullImg(step.img || '')}
            />
            <View className={styles.photoZoomHint}>点击图片放大</View>
          </View>
          {renderPhotoDialog()}
        </View>
      )}

      {/* 图组阶段：手动划动图集 + 下方对话框 */}
      {step && step.type === 'gallery' && (
        <View className={styles.galleryPhase}>
          <View className={styles.galleryHead}>
            <View className={styles.galleryTitle}>{step.title}</View>
            <View className={styles.galleryDragHint}>
              {galleryDir === 'h' ? '可左右拖动' : '可上下拖动'}
            </View>
          </View>

          {galleryDir === 'h' ? (
            <ScrollView
              key={`gallery-h-${stepIndex}`}
              className={styles.galleryScrollH}
              scrollX
              enhanced
              showScrollbar={false}
              onScroll={onGalleryScroll}
            >
              <View className={styles.galleryTrackH}>
                {galleryItems.map((item, i) => (
                  <View
                    key={i}
                    className={
                      item.orient === 'l' ? styles.galleryItemHLand : styles.galleryItemH
                    }
                    onClick={() => setFullImg(item.img)}
                  >
                    <Image className={styles.galleryImg} src={item.img} mode='aspectFit' />
                  </View>
                ))}
              </View>
            </ScrollView>
          ) : (
            <ScrollView
              key={`gallery-v-${stepIndex}`}
              className={styles.galleryScrollV}
              scrollY
              enhanced
              showScrollbar={false}
              onScroll={onGalleryScroll}
            >
              <View className={styles.galleryTrackV}>
                {galleryItems.map((item, i) => (
                  <View
                    key={i}
                    className={
                      item.orient === 'p' ? styles.galleryItemVPort : styles.galleryItemV
                    }
                    onClick={() => setFullImg(item.img)}
                  >
                    <Image className={styles.galleryImg} src={item.img} mode='aspectFit' />
                  </View>
                ))}
              </View>
            </ScrollView>
          )}

          <View className={styles.galleryDialog}>
            <View className={styles.galleryIntro}>{step.intro || ''}</View>
            {galleryHasCap && <View className={styles.galleryCaption}>{galleryCaption}</View>}
            <View className={styles.galleryContinue} onClick={onTapNext}>
              继续 ▶
            </View>
          </View>
        </View>
      )}

      {/* 问答阶段 */}
      {step && step.type === 'qa' && (
        <View className={styles.qaPhase}>
          {answered && step.explain && (
            <View className={styles.qaExplainBox} onClick={goNext}>
              <View className={styles.qaExplainTitle}>📖 解读</View>
              <Text className={styles.qaExplainText}>{step.explain}</Text>
              <View className={styles.qaExplainNext}>继续 ▼</View>
            </View>
          )}
          <View className={styles.qaDialog}>
            <View className={styles.qaTitle}>❓ 问答</View>
            <Text className={styles.qaQuestion}>{step.question}</Text>
            <View className={styles.options}>
              {options.map((o, i) => (
                <View
                  key={o.letter}
                  className={`${styles.option} ${styles[o.state] || ''}`}
                  hoverClass={styles.optionHover}
                  onClick={() => onTapOption(i)}
                >
                  <View className={styles.optionLetter}>{o.letter}</View>
                  <Text className={styles.optionText}>{o.text}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      )}

      {/* 完成阶段 */}
      {step && step.type === 'done' && (
        <View className={styles.donePhase}>
          <View className={styles.doneText}>{doneText || DEFAULT_DONE_TEXT}</View>
          <View className={styles.doneBtn} hoverClass={styles.doneBtnHover} onClick={onExit}>
            返回地图
          </View>
        </View>
      )}

      {/* 全屏照片查看（覆盖层） */}
      {fullImg !== '' && (
        <View className={styles.fullscreen} onClick={() => setFullImg('')}>
          <Image className={styles.fullscreenImg} src={fullImg} mode='aspectFit' />
          <View className={styles.fullscreenHint}>轻触返回</View>
        </View>
      )}
    </View>
  );
}
