class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.45"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.45/dooc-darwin-arm64.tar.gz"
      sha256 "f8e86c964a6f0f355b5f2d90042784917d75d1005d260a8935d822d7e31caf6f"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.45/dooc-darwin-x64.tar.gz"
      sha256 "96c57dc6642c210031e4bcc76360d9932bb7788e7b78967eb82c67db677bb1e8"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.45/dooc-linux-arm64.tar.gz"
      sha256 "c637d85715aa545a90de39be63e6e1adc4f84bcabd8e51408b1cf2eb094f411d"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.45/dooc-linux-x64.tar.gz"
      sha256 "ad272e198afbb62610e480ff5fd4534928c6120898f7c5ebb7ec3d6ca5cde359"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
