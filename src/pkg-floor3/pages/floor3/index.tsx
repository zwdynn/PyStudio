import Taro from '@tarojs/taro';
import VisitScript from '@/components/visit-script';
import { markVisitDone } from '@/services/visit';
import { SCRIPT } from '../../data/script';

const DONE_TEXT = '恭喜通过食品科学与工程学院故事剧情和实地探索模块，请去化工学院';

export default function Floor3Page() {
  return (
    <VisitScript
      script={SCRIPT}
      doneText={DONE_TEXT}
      onDone={() => markVisitDone('food')}
      onExit={() => {
        Taro.navigateBack({ delta: 2 }).catch(() => {
          Taro.reLaunch({ url: '/pages/home/index' });
        });
      }}
    />
  );
}
