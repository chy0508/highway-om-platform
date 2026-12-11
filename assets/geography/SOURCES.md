# 浙江高速路网数据

| 文件 | 来源与处理 |
| --- | --- |
| zhejiang-motorways.geojson | © OpenStreetMap contributors，按 ODbL 1.0 提供。取自 [OpenStreetMap France 浙江提取包](https://download.openstreetmap.fr/extracts/asia/china/)，源数据时间为 2026-12-05 00:36:49 UTC。选取标记为 motorway 且 ref 包含所列国家高速编号的道路。仅合并端点重合的相邻线段，简化至约 10 米精度。经纬度采用 WGS84，保留原始 OSM way ID。城市标记来自同一提取包。覆盖范围限于提取包，各方向可分别成线。详见 [OpenStreetMap 版权与许可](https://www.openstreetmap.org/copyright)。 |
| zhejiang-relief.webp | 使用 [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) 的 Terrarium 高程数据制作分层设色与山体阴影。Web Mercator 第 8 级瓦片范围为 x=210–216，y=103–108；经纬度边界保存在地图模块。参见 [Tilezen 源数据与署名](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。 |
| zhejiang-outline.geojson | 同一浙江提取包内 [浙江省关系 553302](https://www.openstreetmap.org/relation/553302) 的可用外围线段，简化至 0.0015°，供省域视图使用。© OpenStreetMap contributors，ODbL 1.0。 |
| world-relief.webp | 基于项目中随 Cesium 分发的 [Natural Earth II](https://www.naturalearthdata.com/downloads/10m-raster-data/10m-natural-earth-2/) 公有领域底图，重投影至 Web Mercator，供省域以外的小比例尺视图使用。 |

zhejiang-night.webp 为上述 Terrarium 瓦片的夜色地形晕渲，zhejiang-atlas.webp 采用同一范围和投影，重新设色并沿岸渐变，用于综合驾驶舱。zhejiang-globe.webp 是覆盖同一范围的经纬度重投影版本，供三维地球贴图使用。zhejiang-context.geojson 提取同一 OSM 数据中的其他高速主线与海岸线作为地理参照，按 ODbL 1.0 提供。

驾驶舱中的管理里程、设备与事件属于原型演示数据。公开路网图层不包含运营单位的资产权属、桩号或事件坐标。线路孪生将同一套桥隧工程样例按所选示意点的坐标和线路切向定位，不能用于推断现场设备或结构。
