@Entry
@Component
struct Index {
  @State result: string = '待提交'

  build() {
    Column({ space: 16 }) {
      Row() {
        Text('设备适配检查').fontSize(24).fontWeight(FontWeight.Bold)
        Blank()
        Text(this.result).fontColor('#137367')
      }.width('100%')
      Column({ space: 12 }) {
        Text('横竖屏操作验证').fontSize(20)
        Text('请旋转设备，确认底部按钮可以完整显示并正常点击。').fontColor('#536577')
      }.width('100%').height(600).justifyContent(FlexAlign.Center)
      Button('提交').width('100%').height(48).backgroundColor('#12675D')
        .onClick(() => { this.result = '提交成功' })
    }.padding(24).width('100%').height('100%').backgroundColor('#F4F8F9')
  }
}
