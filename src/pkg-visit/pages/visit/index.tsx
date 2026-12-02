import Taro from '@tarojs/taro';
import VisitScript from '@/components/visit-script';
import { markVisitDone } from '@/services/visit';
import { SCRIPT } from '../../data/script';

export default function FoodVisitPage() {
  return (
    <VisitScript
      script={SCRIPT}
      onDone={() => markVisitDone('food')}
      onFinishNext={() => {
        Taro.navigateTo({ url: '/pkg-floor3/pages/floor3/index' });
      }}
    />
  );
}
