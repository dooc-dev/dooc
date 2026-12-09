class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.37"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.37/dooc-darwin-arm64.tar.gz"
      sha256 "28528a7e74f178ac546ceb6ef34fb42696d2a374bd0cd3f6f2bca613ff3346f4"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.37/dooc-darwin-x64.tar.gz"
      sha256 "2677a3fade5fc79d04300e5ba935e659f24b47489124e97951a287407f6bc1af"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.37/dooc-linux-arm64.tar.gz"
      sha256 "18b13a1b0b910bca7572d4056d9dbdf2ecfc8a6962ad34716f3613aeb9e2edf3"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.37/dooc-linux-x64.tar.gz"
      sha256 "73e508a64d6c1654796de2747738edf84f8a8885eeaaa18bcbd5756021b387e7"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
