class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.41"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.41/dooc-darwin-arm64.tar.gz"
      sha256 "59efb42a017570d407491798bb399f68ba783b6ed7f2d7e009bf33af226a16d6"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.41/dooc-darwin-x64.tar.gz"
      sha256 "717d75deab7178182fa0302e3f140c3e7a896e7f57ee6086ab57efdd95bf795d"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.41/dooc-linux-arm64.tar.gz"
      sha256 "23cd2bc9368d6862b21ff11a4a6f49fd192ae31fcb889b66964efc00cb2499b9"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.41/dooc-linux-x64.tar.gz"
      sha256 "8879c8219d96f21c95ef481c43a67edbd8c74745bf395083fd5d808407416b69"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
