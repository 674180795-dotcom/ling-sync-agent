import Foundation
import AVFoundation
import CoreVideo
let path=CommandLine.arguments[1]
let url=URL(fileURLWithPath:path)
let writer=try AVAssetWriter(outputURL:url,fileType:.mp4)
let input=AVAssetWriterInput(mediaType:.video,outputSettings:[AVVideoCodecKey:AVVideoCodecType.h264,AVVideoWidthKey:720,AVVideoHeightKey:1280])
let adaptor=AVAssetWriterInputPixelBufferAdaptor(assetWriterInput:input,sourcePixelBufferAttributes:[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32ARGB,kCVPixelBufferWidthKey as String:720,kCVPixelBufferHeightKey as String:1280])
writer.add(input);writer.startWriting();writer.startSession(atSourceTime:.zero)
for frame in 0..<100 {
 while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval:0.01) }
 var buffer:CVPixelBuffer?;CVPixelBufferPoolCreatePixelBuffer(nil,adaptor.pixelBufferPool!,&buffer)
 let pixel=buffer!;CVPixelBufferLockBaseAddress(pixel,[])
 let data=CVPixelBufferGetBaseAddress(pixel)!.assumingMemoryBound(to:UInt8.self);let stride=CVPixelBufferGetBytesPerRow(pixel)
 for y in 0..<1280 { for x in 0..<720 { let i=y*stride+x*4;data[i]=255;data[i+1]=UInt8(40+frame);data[i+2]=UInt8(70+x/8%100);data[i+3]=UInt8(100+y/16%100) } }
 CVPixelBufferUnlockBaseAddress(pixel,[]);adaptor.append(pixel,withPresentationTime:CMTime(value:Int64(frame),timescale:20))
}
input.markAsFinished();let semaphore=DispatchSemaphore(value:0);writer.finishWriting { semaphore.signal() };semaphore.wait()
if writer.status != .completed { fatalError(String(describing:writer.error)) }
print("Generated 5s 720x1280 original test pattern: \(path)")
