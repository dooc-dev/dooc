class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.35"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.35/dooc-darwin-arm64.tar.gz"
      sha256 "502d85401eb808cb2f257f7987b80264e2f8ddaca790753f1c95df2fa2d2322d"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.35/dooc-darwin-x64.tar.gz"
      sha256 "caad28db6f048501c314f9361b57e4facd155ac32af85c23de7b085a4815060b"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.35/dooc-linux-arm64.tar.gz"
      sha256 "7b7e3998017cfad0e1d2286d3986031ffa715f80365feae447e68c55f69d4f1c"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.35/dooc-linux-x64.tar.gz"
      sha256 "c134e3adffe9c9e832837bd0e5a469d7507b8948621209d4127e5c97e37e280a"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
