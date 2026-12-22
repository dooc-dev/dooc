class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.57"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.57/dooc-darwin-arm64.tar.gz"
      sha256 "12441866e3f2aeb4b64a25ee766777bee70c192c23fa1be5e4632f17ed42b29a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.57/dooc-darwin-x64.tar.gz"
      sha256 "e9c2eee482571b81ffc1760c043b4071d2437786dafac02c13164864d9397e46"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.57/dooc-linux-arm64.tar.gz"
      sha256 "12e18932aaa440b397a81bf2e023c9f5ff964026a1b9f43fd3538e3deee3594e"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.57/dooc-linux-x64.tar.gz"
      sha256 "4d7bcaec1c075ff4bc0f5bcc6f2247f6cdb148b558fbf4431709c2487b492240"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
