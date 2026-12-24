import React, { Suspense, lazy, useState } from 'react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { SettingsPanel } from './SettingsPanel';
import { TimeSlider } from '@components/time/TimeSlider';
import { useVisualizationStore } from '@store/visualizationStore';
import { ImmersiveClock } from './ImmersiveClock';
import { useBreakpoint } from '@hooks/useWindowSize';

// 预览里有一个真的 3D 场景，打开时才下载
const AmbientPanel = lazy(() => import('@components/ambient/AmbientPanel'));

interface MainLayoutProps {
  children: React.ReactNode;
  showTimeSlider?: boolean;
}

export const MainLayout: React.FC<MainLayoutProps> = ({
  children,
  showTimeSlider = true,
}) => {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showAmbient, setShowAmbient] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const { isMd: isWide, isShort } = useBreakpoint();
  // 手机横屏虽然宽，但放不下常驻侧栏
  const isMd = isWide && !isShort;
  const immersive = useVisualizationStore(state => state.immersive);
  const idle = useVisualizationStore(state => state.idle);
  const ambient = useVisualizationStore(state => state.ambient);

  const handleSidebarToggle = () => {
    setSidebarOpen(!sidebarOpen);
  };

  const handleSettingsClick = () => {
    setShowSettings(true);
  };

  const handleInfoClick = () => {
    setShowInfo(true);
  };

  // 在移动设备上默认关闭侧边栏
  React.useEffect(() => {
    if (!isMd) {
      setSidebarOpen(false);
    } else {
      setSidebarOpen(true);
    }
  }, [isMd]);

  return (
    <div
      className={`h-screen bg-gray-50 dark:bg-gray-900 flex flex-col ${
        immersive && idle ? 'hide-cursor' : ''
      }`}
    >
      {/* 顶部导航栏 */}
      {!immersive && (
        <Header
          onSettingsClick={handleSettingsClick}
          onInfoClick={handleInfoClick}
        />
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 侧边栏 */}
        {/* 沉浸模式下只是隐藏，退出后保留原来的状态 */}
        <div className={immersive ? 'hidden' : 'contents'}>
          <Sidebar isOpen={sidebarOpen} onToggle={handleSidebarToggle} />
        </div>

        {/* 主要内容区域 */}
        <main 
          className={`
            relative flex-1 min-w-0 flex flex-col overflow-hidden
            ${isMd && sidebarOpen ? 'ml-0' : ''}
            transition-all duration-300 ease-in-out
          `}
        >
          {/* 地球 / 地图 */}
          <div className="flex-1 min-h-0 relative">
            {children}
          </div>

          {/* 时间控制滑块 */}
          {showTimeSlider && (
            <div
              className={
                immersive
                  ? `absolute inset-x-0 bottom-0 z-20 md:mx-auto md:mb-4 md:max-w-5xl md:rounded-xl
                     overflow-hidden shadow-2xl transition-opacity duration-300 ${
                       idle ? 'opacity-0 pointer-events-none' : 'opacity-95'
                     }`
                  : 'flex-shrink-0'
              }
            >
              <TimeSlider />
            </div>
          )}
          {immersive && idle && !ambient && <ImmersiveClock />}
        </main>
      </div>

      {/* 设置面板 */}
      {showSettings && (
        <SettingsPanel
          onClose={() => setShowSettings(false)}
          onOpenAmbient={() => {
            setShowSettings(false);
            setShowAmbient(true);
          }}
        />
      )}
      {showAmbient && (
        <Suspense fallback={null}>
          <AmbientPanel onClose={() => setShowAmbient(false)} />
        </Suspense>
      )}

      {/* 帮助信息对话框 */}
      {showInfo && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-lg w-full mx-4 max-h-96 overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                使用帮助
              </h3>
              <button
                onClick={() => setShowInfo(false)}
                className="text-gray-500 hover:text-gray-700 dark:text-gray-400 
                         dark:hover:text-gray-200 transition-colors"
              >
                ×
              </button>
            </div>
            
            <div className="space-y-4 text-sm text-gray-600 dark:text-gray-300">
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">鼠标与触摸</h4>
                <ul className="space-y-1 list-disc list-inside ml-4">
                  <li>滚轮：调整时间，每格 1 分钟；按住 Shift 每格 15 分钟</li>
                  <li>拖动地球：旋转</li>
                  <li>Ctrl + 滚轮或双指捏合：缩放地球</li>
                  <li>点击城市：查看详细信息，地球转到该城市</li>
                  <li>双击空白处：回到初始视角</li>
                </ul>
              </div>
              
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">键盘快捷键</h4>
                <ul className="space-y-1 list-disc list-inside ml-4">
                  <li>← / →：时间后退 / 前进 1 分钟；按住 Shift 为 15 分钟</li>
                  <li>空格键：暂停 / 恢复实时</li>
                  <li>F：进入 / 退出全屏；几秒不操作后开始放锁屏动画，动一下鼠标就回来</li>
                  <li>Home键：回到当前时间并恢复实时</li>
                </ul>
              </div>
              
              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">3D 地球</h4>
                <ul className="space-y-1 list-disc list-inside ml-4">
                  <li>赤道外的刻度环是太阳时，12 点永远朝向太阳；橙色指针是基准城市</li>
                  <li>太阳时和钟表时间通常不同，差值来自时区取整、夏令时和均时差</li>
                  <li>地面视角：地球不动，看晨昏线移动</li>
                  <li>看月亮：凑近看当前的月相，可拖动看背面；从月亮看：站在月亮上看地球</li>
                  <li>月亮的方向、大小和明暗是真实的，距离缩短了；标签里的图标是从地球看到的月相</li>
                  <li>太空视角：太阳固定在左侧，看地球绕倾斜的地轴自转</li>
                </ul>
              </div>

              <div>
                <h4 className="font-medium text-gray-900 dark:text-white mb-2">时间控制</h4>
                <ul className="space-y-1 list-disc list-inside ml-4">
                  <li>实时模式：显示当前真实时间</li>
                  <li>暂停后：以暂停那一刻为起点，可查看前后24小时</li>
                  <li>天色带：底色是基准城市当时的天色，左右拖动调时间，点一下跳到那个时刻</li>
                  <li>播放：走到 24 小时后，旁边的按钮切换速度</li>
                  <li>看月亮时改为按月：每格一天，滚轮和方向键每次 1 小时，按住 Shift 为 1 天；可在新月、上弦、满月、下弦之间跳转</li>
                  <li>对比城市：每个城市一行，同一竖线是同一时刻；“选城市”里可以只留几个、调整顺序</li>
                  <li>点日期展开全年昼长：保持钟点不变，换到前后半年内的另一天；下方圆点是满月（亮）和新月（暗）</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};